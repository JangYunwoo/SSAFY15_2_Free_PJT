package com.ssafy.seoulisland.racing.multi;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;

import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 실시간 멀티 카트 레이스 방 (18단계). 방 목록 · 만들기 · 참가 · 나가기(REST) + WebSocket /ws/kart-race/{roomId}.
 *
 * <p>랭킹전(RANKED): 모든 카트 같은 성능 · 끝나면 완주 순위 보상(한 방 한 사람 한 번 = kart_room_results 유일).
 * 친선전(FRIENDLY): 내가 가진 차 성능 모델의 최고 속도 배율(0.9~1.15) · 보상 없음(기록만).
 * 서울섬 도로 코스 방(같이 달리기): 같은 방 · 소켓 · 정산. 순위전은 모두 표준 성능(프런트가 표준 차 물리로 달림) · 친선전은 내 차 그대로.
 * 레이스 중에는 섬 장소가 race:{방} 이라 같은 방 사람끼리만 보인다(Island).
 */
@Service
public class KartRoomService implements com.ssafy.seoulisland.identity.PlayerDisconnector {
    /** 지표 (S0): tick 지연 · 처리 시간. 테스트에서 직접 만들면 기록 안 함 */
    private com.ssafy.seoulisland.ops.RealtimeMeters.Tick tickMeter = com.ssafy.seoulisland.ops.RealtimeMeters.Tick.NOOP;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void realtimeMeters(com.ssafy.seoulisland.ops.RealtimeMeters meters) {
        this.tickMeter = meters.tick("kart", 100, false);
    }

    private static final Logger log = LoggerFactory.getLogger(KartRoomService.class);
    static final Set<String> KINDS = Set.of("RANKED", "FRIENDLY", "ITEM"); // ITEM = 19단계 아이템전 (같은 성능 · 보상 없음 · 랭킹 보드와 분리)
    static final long[] RANK_COINS = {100, 60, 40, 20};
    public static final String OPERATION_TYPE = "KART_ROOM";

    record Connection(UUID player, KartRoomMatch room, WebSocketSession socket) {
    }

    final Map<UUID, KartRoomMatch> rooms = new ConcurrentHashMap<>();
    final Map<UUID, UUID> membership = new ConcurrentHashMap<>();
    final Map<String, Connection> connections = new ConcurrentHashMap<>();
    private final JsonMapper json;
    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final DailyGameRewardCap rewardCap;

    public KartRoomService(JsonMapper json, JdbcClient db, PlatformTransactionManager txManager, DailyGameRewardCap rewardCap) {
        this.json = json;
        this.db = db;
        this.tx = new TransactionTemplate(txManager);
        this.rewardCap = rewardCap;
    }

    KartRoomMatch room(UUID id) {
        KartRoomMatch r = rooms.get(id);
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

    /** 이 방에 참가 중인지 (섬 장소 race:{방} 확인용) */
    public boolean inRoom(UUID player, UUID room) {
        return room.equals(membership.get(player));
    }

    public Map<String, Object> me(UUID player) {
        UUID id = membership.get(player);
        KartRoomMatch r = id == null ? null : rooms.get(id);
        if (r == null) return null;
        synchronized (r) {
            KartRoomMatch.Racer p = r.players.get(player);
            return p == null || p.left ? null : r.view(player, System.currentTimeMillis());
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
        boolean road = !course.loop();
        KartRoomMatch.require(!road || !"ITEM".equals(kind), "아이템전은 카트 트랙에서만 해요");
        int count = capacity == null ? 4 : capacity;
        KartRoomMatch.require(count >= 2 && count <= 4, "방은 2~4명이에요");
        if (rooms.size() >= 40) throw new ApiProblem(503, "KART_ROOM_BUSY", "방이 많아요. 잠시 뒤 다시 시도해 주세요");
        String title = name == null || name.isBlank() ? me.nickname() + (road ? "의 도로 레이스" : "의 카트 레이스") : name.strip();
        KartRoomMatch.require(title.length() <= 30, "방 이름은 30자까지예요");
        long now = System.currentTimeMillis();
        KartRoomMatch r = new KartRoomMatch(title, kind, track, count, now);
        r.join(me.playerId(), me.nickname(), road ? 1 : factor(me.playerId(), kind, modelCode), now);
        rooms.put(r.id, r);
        membership.put(me.playerId(), r.id);
        return r.view(me.playerId(), now);
    }

    public synchronized Map<String, Object> join(PlayerPrincipal me, UUID id, String modelCode) {
        UUID existing = membership.get(me.playerId());
        if (id.equals(existing)) { Map<String, Object> v = me(me.playerId()); if (v != null) return v; }
        requireFree(me.playerId());
        KartRoomMatch r = room(id);
        long now = System.currentTimeMillis();
        r.join(me.playerId(), me.nickname(), r.road() ? 1 : factor(me.playerId(), r.kind, modelCode), now);
        membership.put(me.playerId(), id);
        return r.view(me.playerId(), now);
    }

    private void requireFree(UUID player) {
        Map<String, Object> current = me(player);
        if (current != null && !"finished".equals(current.get("phase")))
            throw new ApiProblem(409, "KART_ROOM_ALREADY_JOINED", "참가 중인 방으로 먼저 돌아가 주세요");
        membership.remove(player);
    }

    public synchronized void leave(UUID player, UUID expected) {
        UUID id = expected == null ? membership.get(player) : expected;
        if (id == null || !membership.remove(player, id)) return;
        KartRoomMatch r = rooms.get(id);
        if (r != null) r.leave(player, System.currentTimeMillis());
        for (Connection c : connections.values())
            if (c.player.equals(player) && c.room == r) { connections.remove(c.socket.getId()); close(c.socket, 1000, "방에서 나갔어요"); }
    }

    public void attach(UUID id, PlayerPrincipal me, WebSocketSession raw) {
        KartRoomMatch r = room(id);
        KartRoomMatch.require(id.equals(membership.get(me.playerId())), "먼저 방에 참가해 주세요");
        WebSocketSession socket = new ConcurrentWebSocketSessionDecorator(raw, 2_000, 256 * 1024);
        long now = System.currentTimeMillis();
        synchronized (r) {
            String old = r.member(me.playerId()).socket;
            r.attach(me.playerId(), raw.getId(), now);
            if (old != null) { Connection prev = connections.remove(old); if (prev != null) close(prev.socket, 4009, "다른 창에서 접속했어요"); }
            connections.put(raw.getId(), new Connection(me.playerId(), r, socket));
        }
        send(socket, Map.of("t", "welcome", "room", r.view(me.playerId(), now)));
    }

    public void detach(String socket) {
        Connection c = connections.remove(socket);
        if (c != null) c.room.detach(c.player, socket, System.currentTimeMillis());
    }

    public void receive(String socket, JsonNode m) {
        Connection c = connections.get(socket);
        if (c == null) return;
        long now = System.currentTimeMillis();
        try {
            switch (m.path("t").asString()) {
                case "pos" -> {
                    Map<String, Object> snap = c.room.position(c.player, m.path("seq").asInt(0), num(m, "x"), num(m, "z"), num(m, "h"), num(m, "v"), now);
                    if (snap != null) send(c.socket, snap);
                }
                case "ready" -> c.room.ready(c.player, m.path("ready").asBoolean(false));
                case "start" -> c.room.start(c.player, now);
                case "leave" -> leave(c.player, c.room.id);
                case "item" -> c.room.useItem(c.player, now);
                default -> { }
            }
        } catch (IllegalArgumentException ex) {
            send(c.socket, Map.of("t", "denied", "message", ex.getMessage()));
        }
    }

    static double num(JsonNode n, String key) {
        JsonNode v = n.path(key);
        return v.isNumber() ? v.asDouble() : Double.NaN;
    }

    @Scheduled(fixedDelay = 100, scheduler = com.ssafy.seoulisland.ops.TickSchedulers.GAME_TICKS)
    public void tick() {
        long started = tickMeter.begin();
        try {
            tickNow();
        } finally {
            tickMeter.end(started);
        }
    }

    private void tickNow() {
        long now = System.currentTimeMillis();
        for (KartRoomMatch r : rooms.values()) {
            r.tick(now);
            if ("finished".equals(r.phase) && !r.settled) settle(r);
            for (Connection c : connections.values()) if (c.room == r) send(c.socket, Map.of("t", "state", "room", r.view(c.player, now)));
            synchronized (r) {
                boolean empty = r.players.values().stream().allMatch(p -> p.left);
                if (empty || ("finished".equals(r.phase) && now - r.finishedAt > 60_000) || ("waiting".equals(r.phase) && now - r.created > KartRoomMatch.WAIT_MS)) {
                    rooms.remove(r.id, r);
                    for (UUID p : r.players.keySet()) membership.remove(p, r.id);
                    for (Connection c : connections.values()) if (c.room == r) { connections.remove(c.socket.getId()); close(c.socket, 1000, "방이 끝났어요"); }
                }
            }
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
        for (KartRoomMatch.Racer p : racers) {
            long coins = paid && p.finished && p.rank >= 1 && p.rank <= 4 ? RANK_COINS[p.rank - 1] : 0;
            try {
                tx.execute(status -> { record(r, p, coins); return null; });
            } catch (DuplicateKeyException e) {
                log.info("kart room result already saved room={} player={}", r.id, p.id);
            } catch (RuntimeException e) {
                log.warn("kart room result failed room={} player={}", r.id, p.id, e);
            }
        }
    }

    private void record(KartRoomMatch r, KartRoomMatch.Racer p, long rankCoins) {
        Instant now = Instant.now();
        var at = now.atOffset(ZoneOffset.UTC);
        UUID op = UUID.randomUUID(), row = UUID.randomUUID();
        // players 행 잠금 뒤 하루 게임 보상 한도로 줄임 (기록 · 원장 모두 실제로 준 금액)
        long coins = 0;
        if (rankCoins > 0) {
            db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(p.id).query(UUID.class).single();
            coins = rewardCap.clamp(p.id, rankCoins, now);
        }
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'COMMITTED', ?)
                """).params(op, p.id, OPERATION_TYPE, "kart-room:" + r.id, "0".repeat(64), at).update();
        db.sql("""
                INSERT INTO kart_room_results(id, room_id, player_id, business_operation_id, kind, track_id, rank, finish_time, dnf, awarded_coins, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """).params(row, r.id, p.id, op, r.kind, r.trackId, p.rank, p.finished ? BigDecimal.valueOf(p.finishTime) : null, !p.finished, coins, at).update();
        if (coins > 0) {
            long total = db.sql("UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now() WHERE id = ? RETURNING coin_balance")
                    .params(coins, p.id).query(Long.class).single();
            db.sql("""
                    INSERT INTO coin_transactions(id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id, leg_type, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """).params(UUID.randomUUID(), p.id, coins, total, CoinReasonType.GAME_REWARD.name(), row, op, CoinLegType.PRIMARY.name(), at).update();
        }
    }

    void send(WebSocketSession socket, Object value) {
        try {
            if (socket.isOpen()) socket.sendMessage(new TextMessage(json.writeValueAsString(value)));
        } catch (Exception ex) {
            detach(socket.getId());
            close(socket, 1011, "연결이 끊겼어요");
        }
    }

    static void close(WebSocketSession socket, int code, String message) {
        try { socket.close(new CloseStatus(code, message)); } catch (Exception ignored) { }
    }
    /** 이용 정지: 이 회원의 연결을 모두 끊는다 */
    @Override
    public int disconnect(UUID playerId, String reason, String message) {
        int n = 0;
        for (Connection c : List.copyOf(connections.values())) {
            if (c.player().equals(playerId)) {
                connections.remove(c.socket().getId());
                close(c.socket(), 4403, "banned"); // 닫는 이유는 123바이트 제한이라 짧게
                n++;
            }
        }
        return n;
    }

}
