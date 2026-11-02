package com.ssafy.seoulisland.racing.multi;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.socket.WebSocketSession;

import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.economy.IncomeSource;
import com.ssafy.seoulisland.game.room.RoomGame;
import com.ssafy.seoulisland.game.room.RoomHub;
import com.ssafy.seoulisland.game.room.RoomRuntime;
import com.ssafy.seoulisland.game.room.RoomSocketHandler;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 실시간 멀티 카트 레이스 방 (18단계). 방 목록 · 만들기 · 참가 · 나가기(REST) + WebSocket /ws/kart-race/{roomId}.
 *
 * <p>랭킹전(RANKED): 모든 카트 같은 성능 · 끝나면 완주 순위 보상(한 방 한 사람 한 번 = kart_room_results 유일).
 * 친선전(FRIENDLY): 내가 가진 차 성능 모델의 최고 속도 배율(0.9~1.15) · 보상 없음(기록만).
 */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.RACING)
@Service
public class KartRoomService implements com.ssafy.seoulisland.identity.PlayerDisconnector, RoomSocketHandler.Endpoint {
    /** 방 · 소켓 · 보내기 · tick 은 공통 RoomHub (S7). 다시 붙기 20초 = KartRoomMatch.RECONNECT_MS (완주 못 함 처리는 방 tick 이) */
    static final RoomHub.Spec SPEC = new RoomHub.Spec("kart", 100, 40, java.time.Duration.ofMillis(KartRoomMatch.RECONNECT_MS), null, false, "kart-race");

    /** 스프링: 보내기 실행기 + 지표 (테스트에서 직접 만들면 부른 스레드에서 보내고 기록 안 함) */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void roomRuntime(RoomRuntime runtime) {
        hub.bind(runtime);
    }

    private static final Logger log = LoggerFactory.getLogger(KartRoomService.class);
    static final Set<String> KINDS = Set.of("RANKED", "FRIENDLY", "ITEM"); // ITEM = 19단계 아이템전 (같은 성능 · 보상 없음 · 랭킹 보드와 분리)
    static final long[] RANK_COINS = {100, 60, 40, 20};
    public static final String OPERATION_TYPE = "KART_ROOM";

    final RoomHub<KartRoomMatch> hub;
    final Map<UUID, KartRoomMatch> rooms;
    final Map<UUID, UUID> membership;
    final Map<String, RoomHub.Conn<KartRoomMatch>> connections;
    private final JsonMapper json;
    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final DailyGameRewardCap rewardCap;
    /** 공통 숙련 경험치 (없으면 건너뜀) */
    private com.ssafy.seoulisland.game.xp.GameXpService gameXp;

    /** 13번 10장 #9: 판 끝 차 마모 (플래그 VEHICLE_WEAR_ENABLED 기본 꺼짐, 결과 행을 쓰는 같은 트랜잭션에서) */
    private com.ssafy.seoulisland.vehicle.VehicleWear wear;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void vehicleWear(com.ssafy.seoulisland.vehicle.VehicleWear wear) {
        this.wear = wear;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void gameXpService(com.ssafy.seoulisland.game.xp.GameXpService gameXp) {
        this.gameXp = gameXp;
    }

    public KartRoomService(JsonMapper json, JdbcClient db, PlatformTransactionManager txManager, DailyGameRewardCap rewardCap) {
        this.json = json;
        this.db = db;
        this.tx = new TransactionTemplate(txManager);
        this.rewardCap = rewardCap;
        this.hub = new RoomHub<>(SPEC, new Rules(), json);
        this.rooms = hub.rooms;
        this.membership = hub.membership;
        this.connections = hub.connections;
    }

    KartRoomMatch room(UUID id) {
        KartRoomMatch r = hub.room(id);
        if (r == null) throw new ApiProblem(404, "KART_ROOM_NOT_FOUND", "방을 찾을 수 없어요");
        return r;
    }

    public List<Map<String, Object>> list() {
        return list(null);
    }

    /** track 이 있으면 그 트랙 · 코스 방만 */
    public List<Map<String, Object>> list(String track) {
        return rooms.values().stream().filter(r -> !"finished".equals(r.phase) && (track == null || track.equals(r.trackId)))
                .map(KartRoomMatch::summary).toList();
    }

    public Map<String, Object> me(UUID player) {
        UUID id = membership.get(player);
        KartRoomMatch r = id == null ? null : rooms.get(id);
        if (r == null) return null;
        synchronized (r) {
            KartRoomMatch.Racer p = r.players.get(player);
            return p == null || p.left ? null : hub.addressed(r.id, r.view(player, System.currentTimeMillis()));
        }
    }

    /** 친선전 성능 배율: 가진 모델(또는 기본 차)의 최고 속도 / 11 → 0.9~1.15. 랭킹전은 1. */
    double factor(UUID player, String kind, String modelCode) {
        if (!"FRIENDLY".equals(kind) || modelCode == null) return 1;
        // (도로 코스 방은 호출하지 않음: 친선전도 프런트가 내 차 물리 그대로 달리고, 서버 속도 상한은 코스 공통)
        BigDecimal top = db.sql("""
                SELECT (bc.base_physics->>'maxSpeed')::numeric * (1 + COALESCE((vm.tuning_config->>'speed')::numeric, 0) / 100)
                FROM vehicle_models vm JOIN vehicle_body_classes bc ON bc.code = vm.body_class
                WHERE vm.model_code = ? AND (vm.starter OR EXISTS (SELECT 1 FROM player_vehicle_models p WHERE p.player_id = ? AND p.model_code = vm.model_code))
                """).params(modelCode, player).query(BigDecimal.class).optional()
                .orElseThrow(() -> new ApiProblem(400, "KART_ROOM_INVALID", "가지고 있지 않은 성능 모델이에요"));
        double f = top.divide(BigDecimal.valueOf(11), 6, RoundingMode.HALF_UP).doubleValue();
        return Math.round(Math.min(1.15, Math.max(0.9, f)) * 1000) / 1000.0;
    }

    public synchronized Map<String, Object> create(PlayerPrincipal me, String name, String kind, String track, Integer capacity, String modelCode) {
        requireFree(me.playerId());
        KartRoomMatch.require(KINDS.contains(kind), "랭킹전 또는 친선전이어야 해요");
        RoomCourse course = RoomCourse.get(track);
        KartRoomMatch.require(course != null, "없는 트랙이에요");
        int count = capacity == null ? 4 : capacity;
        KartRoomMatch.require(count >= 2 && count <= 4, "방은 2~4명이에요");
        hub.requireSlot(() -> new ApiProblem(503, "KART_ROOM_BUSY", "방이 많아요. 잠시 뒤 다시 시도해 주세요"));
        String title = name == null || name.isBlank() ? me.nickname() + "의 카트 레이스" : name.strip();
        KartRoomMatch.require(title.length() <= 30, "방 이름은 30자까지예요");
        long now = System.currentTimeMillis();
        KartRoomMatch r = new KartRoomMatch(title, kind, track, count, now);
        r.join(me.playerId(), me.nickname(), factor(me.playerId(), kind, modelCode), now);
        hub.opened(r, me.playerId());
        return hub.addressed(r.id, r.view(me.playerId(), now));
    }

    public synchronized Map<String, Object> join(PlayerPrincipal me, UUID id, String modelCode) {
        UUID existing = membership.get(me.playerId());
        if (id.equals(existing)) { Map<String, Object> v = me(me.playerId()); if (v != null) return v; }
        hub.requireOpen();
        requireFree(me.playerId());
        KartRoomMatch r = room(id);
        long now = System.currentTimeMillis();
        r.join(me.playerId(), me.nickname(), factor(me.playerId(), r.kind, modelCode), now);
        hub.joined(me.playerId(), id);
        return hub.addressed(r.id, r.view(me.playerId(), now));
    }

    private void requireFree(UUID player) {
        Map<String, Object> current = me(player);
        if (current != null && !"finished".equals(current.get("phase")))
            throw new ApiProblem(409, "KART_ROOM_ALREADY_JOINED", "참가 중인 방으로 먼저 돌아가 주세요");
        membership.remove(player);
    }

    public synchronized void leave(UUID player, UUID expected) {
        UUID id = expected == null ? membership.get(player) : expected;
        hub.leave(player, id, "방에서 나갔어요");
    }

    @Override
    public void attach(UUID id, PlayerPrincipal me, WebSocketSession raw) {
        KartRoomMatch r = room(id);
        KartRoomMatch.require(id.equals(membership.get(me.playerId())), "먼저 방에 참가해 주세요");
        hub.attach(r, me.playerId(), raw);
    }

    @Override
    public void detach(String socket) {
        hub.detach(socket);
    }

    @Override
    public void receive(String socket, JsonNode m) {
        hub.receive(socket, m);
    }

    static double num(JsonNode n, String key) {
        JsonNode v = n.path(key);
        return v.isNumber() ? v.asDouble() : Double.NaN;
    }

    @Scheduled(fixedDelay = 100, scheduler = com.ssafy.seoulisland.ops.TickSchedulers.GAME_TICKS)
    public void tick() {
        hub.tick();
    }

    /** 카트 규칙: 화면이 위치를 보내면 KartRoomMatch 가 검사(순간이동 → snap). 10Hz 로 방 상태 */
    final class Rules implements RoomGame<KartRoomMatch> {
        @Override public UUID id(KartRoomMatch r) { return r.id; }
        @Override public boolean member(KartRoomMatch r, UUID player) { KartRoomMatch.Racer p = r.players.get(player); return p != null && !p.left; }
        @Override public Collection<UUID> players(KartRoomMatch r) { return r.players.keySet(); }
        @Override public String attach(KartRoomMatch r, UUID player, String session, long now) {
            String old = r.member(player).socket;
            r.attach(player, session, now);
            return old;
        }
        @Override public void detach(KartRoomMatch r, UUID player, String session, long now) { r.detach(player, session, now); }
        @Override public void leave(KartRoomMatch r, UUID player, long now) { r.leave(player, now); }
        /** 다시 붙기 시간이 지나면 완주 못 함 — KartRoomMatch.tick 이 한다 */
        @Override public void expired(KartRoomMatch r, UUID player, long now) { }
        @Override public Object welcome(KartRoomMatch r, UUID player, long now) { return Map.of("t", "welcome", "room", r.view(player, now)); }
        @Override public void onInput(RoomHub.Conn<KartRoomMatch> c, JsonNode m, long now) {
            switch (m.path("t").asString()) {
                case "pos" -> {
                    Map<String, Object> snap = c.room.position(c.player, m.path("seq").asInt(0), num(m, "x"), num(m, "z"), num(m, "h"), num(m, "v"), now);
                    if (snap != null) hub.event(c, snap);
                }
                case "ready" -> c.room.ready(c.player, m.path("ready").asBoolean(false));
                case "start" -> c.room.start(c.player, now);
                case "leave" -> KartRoomService.this.leave(c.player, c.room.id);
                case "item" -> c.room.useItem(c.player, now);
                default -> { }
            }
        }
        @Override public void tick(KartRoomMatch r, long now) { r.tick(now); }
        @Override public boolean resultPending(KartRoomMatch r) { return "finished".equals(r.phase) && !r.settled; }
        @Override public void result(KartRoomMatch r) { if ("finished".equals(r.phase) && !r.settled) settle(r); }
        @Override public Object snapshot(KartRoomMatch r, UUID player, long now) { return Map.of("t", "state", "room", r.view(player, now)); }
        @Override public String closeReason(KartRoomMatch r, long now) {
            boolean empty = r.players.values().stream().allMatch(p -> p.left);
            return empty || ("finished".equals(r.phase) && now - r.finishedAt > 60_000) || ("waiting".equals(r.phase) && now - r.created > KartRoomMatch.WAIT_MS) ? "방이 끝났어요" : null;
        }
    }

    /** 끝난 방: 결과 저장 + 랭킹전 완주 순위 보상 (한 방 한 사람 한 번). */
    void settle(KartRoomMatch r) {
        List<KartRoomMatch.Racer> racers;
        synchronized (r) {
            if (r.settled) return;
            r.settled = true;
            racers = r.players.values().stream().filter(p -> !p.spectator).toList();
        }
        // 실제로 완주한 사람이 둘 이상일 때만 (상대가 나가거나 미완주면 혼자 달린 판 = 1등 보상 파밍 막기)
        boolean paid = "RANKED".equals(r.kind) && racers.stream().filter(p -> p.finished).count() >= 2;
        long finishers = racers.stream().filter(p -> p.finished).count();
        for (KartRoomMatch.Racer p : racers) {
            long coins = paid && p.finished && p.rank >= 1 && p.rank <= 4 ? RANK_COINS[p.rank - 1] : 0;
            try {
                tx.execute(status -> { record(r, p, coins, finishers); return null; });
            } catch (DuplicateKeyException e) {
                log.info("kart room result already saved room={} player={}", r.id, p.id);
            } catch (RuntimeException e) {
                log.warn("kart room result failed room={} player={}", r.id, p.id, e);
            }
        }
    }

    private void record(KartRoomMatch r, KartRoomMatch.Racer p, long rankCoins, long finishers) {
        Instant now = Instant.now();
        var at = now.atOffset(ZoneOffset.UTC);
        UUID op = UUID.randomUUID(), row = UUID.randomUUID();
        // players 행 잠금 뒤 하루 게임 보상 한도로 줄임 (기록 · 원장 모두 실제로 준 금액)
        long coins = 0;
        if (rankCoins > 0) {
            db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(p.id).query(UUID.class).single();
            coins = rewardCap.clamp(p.id, IncomeSource.KART, rankCoins, now);
        }
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'COMMITTED', ?)
                """).params(op, p.id, OPERATION_TYPE, "kart-room:" + r.id, "0".repeat(64), at).update();
        db.sql("""
                INSERT INTO kart_room_results(id, room_id, player_id, business_operation_id, kind, track_id, rank, finish_time, dnf, awarded_coins, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """).params(row, r.id, p.id, op, r.kind, r.trackId, p.rank, p.finished ? BigDecimal.valueOf(p.finishTime) : null, !p.finished, coins, at).update();
        if (wear != null && p.finished) wear.raceFinished(p.id, "kart-room:" + r.id);
        if (gameXp != null)
            gameXp.grant(com.ssafy.seoulisland.kart.KartXp.room(r.id, p.id, p.finished, p.left, p.rank, finishers, p.finished ? p.finishTime : null));
        if (coins > 0) {
            long total = db.sql("UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now() WHERE id = ? RETURNING coin_balance")
                    .params(coins, p.id).query(Long.class).single();
            db.sql("""
                    INSERT INTO coin_transactions(id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id, leg_type, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """).params(UUID.randomUUID(), p.id, coins, total, CoinReasonType.GAME_REWARD.name(), row, op, CoinLegType.PRIMARY.name(), at).update();
        }
    }

    /** 이용 정지: 이 회원의 연결을 모두 끊는다 */
    @Override
    public int disconnect(UUID playerId, String reason, String message) {
        return hub.disconnect(playerId);
    }

}
