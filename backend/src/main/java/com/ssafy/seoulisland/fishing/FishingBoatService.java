package com.ssafy.seoulisland.fishing;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadLocalRandom;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.fishing.FishingRules.Access;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.IslandListener;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/**
 * 배낚시 (7번 작업 4장). 출항권 없이 수상택시(섬 place = boat)를 몰고 나가 멈춘 뒤 낚는다. fishing_boat_trips 는 예전 출항권 기록 (새로 만들지 않음).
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
    private final WaterMask water;
    private final ExecutorService cleanup = Executors.newVirtualThreadPerTaskExecutor();

    public FishingBoatService(JdbcClient db, BusinessOperations operations, Island island, FishingFlags flags, FishingZones zones,
            TransactionTemplate tx, WaterMask water) {
        this.water = water;
        this.db = db;
        this.operations = operations;
        this.island = island;
        this.flags = flags;
        this.zones = zones;
        this.tx = tx;
    }

    public record StartRequest(String boatType, String zone) {}

    /**
     * 예전 출항권 사기 — 이제 출항권은 없다 (2026-11-02: 노량진 시장 출항권 없앰). 수상택시를 멈추면 누구나 배 위에서 낚는다
     * ({@link #boatSpot}). 예전 화면 · 직접 호출이 냥을 내지 않도록 항상 410 으로 거절한다.
     */
    public BusinessOperations.Result start(PlayerPrincipal me, String key, StartRequest req) {
        throw new ApiProblem(410, "FISH_BOAT_TICKET_GONE", "출항권은 없어졌어요. 수상택시를 멈추고 바로 낚시하면 돼요.");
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

    /** 출항권 없이 배에서 낚는 바다 구역 (던질 때마다 하나를 고른다) */
    static final List<String> SEA_ZONES = List.of("SOUTH_COAST", "WEST_TIDAL", "EAST_COAST", "JEJU_REEF", "OFFSHORE");
    static final String HAN_ZONE = "HAN_RIVER";
    /** 낚는 중 이 배수(× 정박 속도)를 넘게 움직이면 판 무효 */
    static final double MOVED_FACTOR = 3;

    /**
     * 배 위 낚시 자리 검증 (FishingMarketService.cast 안, 같은 트랜잭션). 출항권은 없앴다: 배를 타고 멈추면 누구나 낚는다.
     * 한강이면 한강 구역, 바다면 바다 구역 중 하나를 골라 그 구역이 허락하는 가장 먼 배 접근으로 낚는다.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public FishingMarketService.Spot boatSpot(UUID player, Island.FishingPose pose, String water) {
        if (!flags.on(FishingFlags.BOAT_FISHING)) throw new ApiProblem(403, "FISH_BOAT_OFF", "배낚시가 잠시 꺼져 있어요.");
        if (pose.speed() > zones.maxMooringSpeed()) throw new ApiProblem(409, "FISH_BOAT_MOVING", "배를 멈춘 뒤 낚시해 주세요.");
        // 물 종류는 클라이언트 힌트가 아니라 서버 물 지도(shared/water-mask.json)로 정한다: 배가 진짜 바다 · 한강 위여야 한다
        String kind = this.water.fishingWater(pose.x(), pose.z())
                .orElseThrow(() -> new ApiProblem(422, "FISH_BOAT_NOT_ON_WATER", "배가 바다나 한강 위에 있을 때 낚시할 수 있어요."));
        String code = "han".equals(kind) ? HAN_ZONE : SEA_ZONES.get(ThreadLocalRandom.current().nextInt(SEA_ZONES.size()));
        FishingZones.Zone zone = zones.byCode(code).orElseThrow();
        Access access = zone.allows(Access.OFFSHORE_BOAT) ? Access.OFFSHORE_BOAT : Access.COASTAL_BOAT;
        return new FishingMarketService.Spot(zone, access, null);
    }

    /** 배낚시 판을 낚아 올릴 때: 아직 배 위인지 (내렸으면 무효 + 미끼 되돌림). */
    @Transactional(propagation = Propagation.MANDATORY)
    public void checkStillAboard(UUID player, UUID castId, Optional<Island.FishingPose> pose) {
        boolean aboard = pose.isPresent() && "boat".equals(pose.get().place());
        // 낚는 동안 배를 몰고 가 버렸으면 (정박 속도의 3배 넘게) 이번 판은 무효
        boolean sailedAway = aboard && pose.get().speed() > zones.maxMooringSpeed() * MOVED_FACTOR;
        if (aboard && !sailedAway) return;
        // 거절(예외)로 바깥 트랜잭션이 되돌려져도 무효 처리는 남도록 따로 커밋
        TransactionTemplate own = new TransactionTemplate(tx.getTransactionManager());
        own.setPropagationBehavior(org.springframework.transaction.TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        own.executeWithoutResult(s -> voidCasts("id=?", castId));
        if (sailedAway) throw new ApiProblem(409, "FISH_BOAT_MOVED", "배가 움직여서 이번 낚시는 무효가 됐어요.");
        throw new ApiProblem(409, "FISH_BOAT_LEFT", "배에서 내려서 이번 낚시는 무효가 됐어요.");
    }
}
