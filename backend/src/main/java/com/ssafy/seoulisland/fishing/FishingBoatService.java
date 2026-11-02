package com.ssafy.seoulisland.fishing;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.fishing.FishingRules.Access;
import com.ssafy.seoulisland.game.xp.GameMastery;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.IslandListener;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/**
 * 배낚시 (7번 작업 4장). 출항권(fishing_boat_trips)을 사서 수상택시(섬 place = boat)를 몰고 나가 멈춘 뒤 낚는다.
 *
 * <p>서버가 다시 검증한다: 탑승 중(place boat) · 출항권 유효 · 배 종류가 닿는 구역 · 정박(속도 ≤ maxSpeed) ·
 * 금지 구역(선착장 · 항로 — 좌표는 강다영 협의) · 미니게임(레이싱) 중 불가 · 동승자는 운전자 출항권으로 각자 결과 · 쿨다운 ·
 * 연결이 끊기면 진행 중인 판 무효 + 미끼 1개 되돌림(한 번만).
 *
 * <p>구역 좌표가 아직 없어(강다영 협의) 구역은 출항할 때 고른 목적지로 정한다. 찌가 떨어진 물(한강 · 바다)은 그 목적지와 맞아야 한다.
 */
@Service
public class FishingBoatService implements IslandListener {
    private static final Logger log = LoggerFactory.getLogger(FishingBoatService.class);
    public static final String FEE_REASON = "FISHING_BOAT_FEE";
    /** 한 번 출항 = 20분 (설계 결정 7: 연안 150 · 먼바다 300냥/시간 → 50 · 100냥) */
    static final int TRIP_MINUTES = 20;
    static final int BAIT_PER_TRIP = 120;
    /** 도감 25종 단계 보상: 낚싯배 이용료 할인 */
    static final double DEX25_DISCOUNT = 0.2;

    public record Boat(String code, String label, Access access, List<String> zones, int minLevel, long fee) {}

    public static final List<Boat> BOATS = List.of(
            new Boat("SMALL_BOAT", "소형 보트", Access.COASTAL_BOAT, List.of("HAN_RIVER"), 0, 20),
            new Boat("FISHING_BOAT", "낚싯배", Access.COASTAL_BOAT, List.of("SOUTH_COAST", "WEST_TIDAL", "EAST_COAST"), 5, 50),
            new Boat("OFFSHORE_BOAT", "먼바다 낚싯배", Access.OFFSHORE_BOAT, List.of("JEJU_REEF", "OFFSHORE", "SOUTH_COAST", "EAST_COAST"), 15, 100));

    public static Optional<Boat> boat(String code) {
        return BOATS.stream().filter(b -> b.code().equals(code)).findFirst();
    }

    public record Trip(UUID id, UUID playerId, String boatType, Access access, String zone, int baitLeft, boolean expired) {}

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final Island island;
    private final FishingFlags flags;
    private final FishingZones zones;
    private final TransactionTemplate tx;
    private final ExecutorService cleanup = Executors.newVirtualThreadPerTaskExecutor();

    public FishingBoatService(JdbcClient db, BusinessOperations operations, Island island, FishingFlags flags, FishingZones zones,
            TransactionTemplate tx) {
        this.db = db;
        this.operations = operations;
        this.island = island;
        this.flags = flags;
        this.zones = zones;
        this.tx = tx;
    }

    public record StartRequest(String boatType, String zone) {}

    /** 출항권 사기 (냥 차감, 멱등). 한 사람에 하나만, 끝나기 전엔 새로 못 산다. */
    @Transactional
    public BusinessOperations.Result start(PlayerPrincipal me, String key, StartRequest req) {
        if (!flags.on(FishingFlags.BOAT_FISHING)) throw new ApiProblem(403, "FISH_BOAT_OFF", "배낚시가 잠시 꺼져 있어요.");
        Boat boat = boat(req == null ? null : req.boatType()).orElseThrow(() -> new ApiProblem(400, "FISH_BOAT_UNKNOWN", "모르는 배예요."));
        String zone = req.zone() == null || req.zone().isBlank() ? boat.zones().getFirst() : req.zone();
        if (!boat.zones().contains(zone) || zones.byCode(zone).map(z -> !z.allows(boat.access())).orElse(true))
            throw new ApiProblem(400, "FISH_ACCESS_DENIED", "이 배로는 갈 수 없는 구역이에요.");
        UUID player = db.sql("SELECT id FROM players WHERE id=? AND account_id=? FOR UPDATE").params(me.playerId(), me.accountId())
                .query(UUID.class).optional().orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
        return operations.execute(player, "FISH_BOAT_TRIP", key, "trip:v1:" + boat.code() + ":" + zone, 201, operation -> {
            expireOld(player);
            if (activeTrip(player).isPresent()) throw new ApiProblem(409, "FISH_BOAT_TRIP_ACTIVE", "이미 출항 중이에요. 끝낸 뒤 다시 사 주세요.");
            int level = GameMastery.level(db.sql("SELECT COALESCE((SELECT xp FROM player_game_xp WHERE player_id=? AND game_id='fish'),0)")
                    .param(player).query(Integer.class).single());
            if (level < boat.minLevel())
                throw new ApiProblem(403, "FISH_BOAT_LEVEL", boat.label() + "는 낚시 숙련 Lv " + boat.minLevel() + "부터 탈 수 있어요.");
            // 진짜 25종 보상만 (칭호 fishdex:25 가 붙음). 관리자 '도감 모두 켜기' 의 0냥 표시(칭호 없음)는 할인 없음
            boolean dex25 = db.sql("SELECT EXISTS(SELECT 1 FROM fish_collection_rewards WHERE player_id=? AND reward_code='dex:25' AND title_code IS NOT NULL)")
                    .param(player).query(Boolean.class).single();
            long fee = dex25 ? Math.max(1, Math.round(boat.fee() * (1 - DEX25_DISCOUNT))) : boat.fee();
            long before = db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
            if (before < fee) throw new ApiProblem(409, "INSUFFICIENT_COINS", "냥이 모자라요. (" + fee + "냥 필요)");
            long balance = before - fee;
            db.sql("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?").params(balance, player).update();
            UUID id = UUID.randomUUID();
            db.sql("""
                    INSERT INTO fishing_boat_trips(id,player_id,boat_type,access,zone_code,fee,bait_left,expires_at)
                    VALUES (?,?,?,?,?,?,?,now() + make_interval(mins => ?))
                    """).params(id, player, boat.code(), boat.access().name(), zone, fee, BAIT_PER_TRIP, TRIP_MINUTES).update();
            db.sql("""
                    INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id)
                    VALUES (?,?,?,?,'FISHING_BOAT_FEE',?,?)
                    """).params(UUID.randomUUID(), player, -fee, balance, id, operation).update();
            Map<String, Object> out = view(activeTrip(player).orElseThrow());
            out.put("fee", fee);
            out.put("coinBalance", balance);
            return out;
        });
    }

    /** 출항 끝내기 (멱등): 진행 중인 판은 무효, 미끼 되돌림 */
    @Transactional
    public Map<String, Object> end(PlayerPrincipal me) {
        Optional<Trip> trip = activeTrip(me.playerId());
        trip.ifPresent(t -> close(t.id(), "ENDED", "player"));
        return Map.of("ended", trip.isPresent());
    }

    @Transactional(readOnly = true)
    public Map<String, Object> current(PlayerPrincipal me) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("enabled", flags.on(FishingFlags.BOAT_FISHING));
        out.put("trip", activeTrip(me.playerId()).filter(t -> !t.expired()).map(FishingBoatService::view).orElse(null));
        out.put("boats", BOATS.stream().map(b -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", b.code());
            m.put("label", b.label());
            m.put("access", b.access().name());
            m.put("zones", b.zones().stream().map(z -> Map.of("code", z, "name", zones.byCode(z).map(FishingZones.Zone::name).orElse(z))).toList());
            m.put("minLevel", b.minLevel());
            m.put("fee", b.fee());
            m.put("minutes", TRIP_MINUTES);
            return m;
        }).toList());
        out.put("zonesPending", "구역 좌표는 월드맵 담당(강다영)과 협의 전이라 바다 구역은 출항 목적지로 정해요");
        return out;
    }

    static Map<String, Object> view(Trip t) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", t.id());
        m.put("boatType", t.boatType());
        m.put("access", t.access().name());
        m.put("zone", t.zone());
        m.put("baitLeft", t.baitLeft());
        return m;
    }

    Optional<Trip> activeTrip(UUID player) {
        return db.sql("""
                SELECT id,player_id,boat_type,access,zone_code,bait_left,expires_at <= now() AS expired
                FROM fishing_boat_trips WHERE player_id=? AND status='ACTIVE'
                """).param(player).query((rs, i) -> new Trip(rs.getObject("id", UUID.class), rs.getObject("player_id", UUID.class),
                rs.getString("boat_type"), Access.valueOf(rs.getString("access")), rs.getString("zone_code"), rs.getInt("bait_left"),
                rs.getBoolean("expired"))).optional();
    }

    private void expireOld(UUID player) {
        db.sql("SELECT id FROM fishing_boat_trips WHERE player_id=? AND status='ACTIVE' AND expires_at <= now()").param(player)
                .query(UUID.class).list().forEach(id -> close(id, "ENDED", "expired"));
    }

    /** 출항 닫기: 그 출항의 진행 판을 무효로, 무효가 된 판마다 미끼 1개 되돌림 (판마다 bait_refunded 로 한 번만) */
    void close(UUID tripId, String status, String reason) {
        voidCasts("trip_id=?", tripId);
        db.sql("UPDATE fishing_boat_trips SET status=?,ended_at=now(),end_reason=? WHERE id=? AND status='ACTIVE'")
                .params(status, reason, tripId).update();
    }

    /** 진행 중인 판(CASTING)을 무효로 하고 배낚시 판이면 미끼를 되돌린다. 이미 무효면 아무 일 없음 (멱등). */
    int voidCasts(String where, Object param) {
        List<UUID> trips = db.sql("""
                UPDATE sea_fish_catches SET status='VOID', bait_refunded = (trip_id IS NOT NULL)
                WHERE status='CASTING' AND %s RETURNING trip_id
                """.formatted(where)).param(param).query((rs, i) -> rs.getObject(1, UUID.class)).list();
        for (UUID trip : trips)
            if (trip != null) db.sql("UPDATE fishing_boat_trips SET bait_left=bait_left+1 WHERE id=?").param(trip).update();
        return trips.size();
    }

    /** 섬 접속이 끊김 (퇴장 유예가 지난 뒤) → 진행 판 무효 · 출항 무효. Island 잠금 안에서 불리므로 따로 실행한다. */
    @Override
    public void memberLeft(UUID playerId) {
        cleanup.submit(() -> {
            try {
                disconnected(playerId);
            } catch (RuntimeException e) {
                log.warn("event=fishing_disconnect_cleanup_failed player={} error={}", playerId, e.getClass().getSimpleName());
            }
        });
    }

    /** 연결 끊김 정리 (멱등) — 바로 부를 수도 있다 (테스트 · 관리자) */
    public void disconnected(UUID playerId) {
        tx.executeWithoutResult(s -> {
            voidCasts("player_id=?", playerId);
            activeTrip(playerId).ifPresent(t -> close(t.id(), "VOID", "disconnect"));
        });
    }

    /** 배 위 낚시 자리 검증 (FishingMarketService.cast 안, 같은 트랜잭션). */
    @Transactional(propagation = Propagation.MANDATORY)
    public FishingMarketService.Spot boatSpot(UUID player, Island.FishingPose pose, String water) {
        if (!flags.on(FishingFlags.BOAT_FISHING)) throw new ApiProblem(403, "FISH_BOAT_OFF", "배낚시가 잠시 꺼져 있어요.");
        UUID owner = pose.driverPlayer() != null ? pose.driverPlayer() : player; // 동승자는 운전자 출항권
        Trip trip = activeTrip(owner).orElseThrow(() -> new ApiProblem(403, "FISH_BOAT_NO_TRIP", "낚싯배 출항권이 없어요. 노량진 수산시장에서 사 주세요."));
        if (trip.expired()) {
            close(trip.id(), "ENDED", "expired");
            throw new ApiProblem(403, "FISH_BOAT_TRIP_EXPIRED", "출항 시간이 끝났어요.");
        }
        if (pose.speed() > zones.maxMooringSpeed()) throw new ApiProblem(409, "FISH_BOAT_MOVING", "배를 멈춘 뒤 낚시해 주세요.");
        if (trip.baitLeft() <= 0) throw new ApiProblem(409, "FISH_BAIT_EMPTY", "미끼를 다 썼어요.");
        Boat boat = boat(trip.boatType()).orElseThrow();
        // 찌가 떨어진 물이 출항권과 맞아야 한다: 한강 출항권(소형 보트)은 한강, 바다 출항권은 바다 (화면 boatFishing.js 와 같은 안내)
        boolean han = "han".equalsIgnoreCase(water), hanTrip = HAN_ZONE.equals(trip.zone());
        if (han != hanTrip) throw new ApiProblem(403, "FISH_ACCESS_DENIED", wrongWaterMessage(boat, hanTrip));
        String zoneCode = trip.zone();
        FishingZones.Zone zone = zones.byCode(zoneCode).orElseThrow();
        if (!boat.zones().contains(zoneCode) || !zone.allows(trip.access()))
            throw new ApiProblem(403, "FISH_ACCESS_DENIED", "이 배로는 여기서 낚시할 수 없어요.");
        db.sql("UPDATE fishing_boat_trips SET bait_left=bait_left-1 WHERE id=? AND bait_left > 0").param(trip.id()).update();
        return new FishingMarketService.Spot(zone, trip.access(), trip.id());
    }

    static final String HAN_ZONE = "HAN_RIVER";
    /** 바다가 있는 곳 (화면 boatFishing.js BOAT_SEA_HINT 와 같게) */
    static final String SEA_HINT = "강서 선착장 서쪽 한강 하구나 강동 선착장 동쪽 바다로 나가 주세요.";

    /** 출항권과 다른 물에서 던졌을 때: 어디로 가야 하는지 알려 준다 */
    static String wrongWaterMessage(Boat boat, boolean hanTrip) {
        return hanTrip ? boat.label() + " 출항권은 한강에서만 낚시할 수 있어요. 한강으로 돌아가 주세요."
                : boat.label() + " 출항권은 바다에서 낚시해요. " + SEA_HINT;
    }

    /** 배낚시 판을 낚아 올릴 때: 아직 배 위인지 (내렸으면 무효 + 미끼 되돌림). */
    @Transactional(propagation = Propagation.MANDATORY)
    public void checkStillAboard(UUID player, UUID castId, Optional<Island.FishingPose> pose) {
        if (pose.isPresent() && "boat".equals(pose.get().place())) return;
        // 거절(예외)로 바깥 트랜잭션이 되돌려져도 무효 처리는 남도록 따로 커밋
        TransactionTemplate own = new TransactionTemplate(tx.getTransactionManager());
        own.setPropagationBehavior(org.springframework.transaction.TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        own.executeWithoutResult(s -> voidCasts("id=?", castId));
        throw new ApiProblem(409, "FISH_BOAT_LEFT", "배에서 내려서 이번 낚시는 무효가 됐어요.");
    }
}
