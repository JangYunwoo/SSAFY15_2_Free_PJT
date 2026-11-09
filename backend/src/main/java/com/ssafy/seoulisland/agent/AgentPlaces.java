package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 장소 레지스트리 · 인구밀도 분산 (터미널 3, docs/designs/agent-visible-life.md).
 *
 * <p>실제 장소 ID(섬 서버가 받는 {@code pl} 값)마다 종류 · 수용 인원 · 권장 인원 · 사람 몫을 둔다.
 * 지금 그 장소에 있는 사람 · 에이전트 수는 섬 서버의 연결된 회원에서 센다 (실행기 보고가 아니라 실제 서버 위치).
 *
 * <pre>
 * desiredAgents = clamp(round(recommended × timeFactor(시각, 종류) × crowd(사람)), minVisible, capacity − max(사람, 사람 몫))
 * crowd = 사람이 권장 인원 이상이면 0.3 · 사람이 있으면 0.7 · 비면 1
 * </pre>
 * 사람을 먼저: 사람 몫(humanReserve)은 사람이 없어도 비워 둔다. 사람이 많아지면 에이전트 몫이 줄어든다.
 * 50명이 매 틱 전수 탐색하지 않게 계산은 {@link #CACHE} 동안 한 번만 한다.
 */
@Service
public class AgentPlaces {

    /** 장소 하나. activities: 이 장소에서 하는 콘텐츠 (관리자 · 실행기 고르기) */
    public record Place(String placeId, String type, String displayName, int capacity, int recommended, int humanReserve,
            int minVisible, List<String> activities) {
    }

    static final List<Place> REGISTRY = List.of(
            new Place("shop:casino", "casino", "강원 카지노", 16, 4, 4, 1, List.of("casino")),
            new Place("shop:furniture", "shop", "논현 가구점", 4, 1, 1, 1, List.of("shopping")),
            new Place("shop:boutique", "shop", "성수 옷가게", 4, 1, 1, 0, List.of("shopping", "buy_style")),
            new Place("shop:clinic", "shop", "뷰티 성형외과", 3, 1, 1, 0, List.of("shopping", "buy_style")),
            new Place("shop:salon", "shop", "홍대 미용실", 3, 1, 1, 0, List.of("shopping", "buy_style")),
            new Place("shop:noryangjin", "market", "노량진 수산시장", 8, 2, 2, 0, List.of("fishing")),
            new Place("shop:farmshop", "shop", "농장 상점", 4, 1, 1, 0, List.of("farming")),
            new Place("shop:farmtower:1", "farm", "농장 빌딩 1층", 8, 2, 2, 0, List.of("farming")),
            new Place("shop:farmtower:2", "farm", "농장 빌딩 2층", 8, 2, 2, 0, List.of("farming")),
            new Place("shop:farmtower:3", "farm", "농장 빌딩 3층", 8, 2, 2, 0, List.of("farming")),
            new Place("mini:karaoke", "minigame", "코인노래방", 4, 1, 1, 1, List.of("minigame")),
            new Place("mini:claw", "minigame", "홍대 인형뽑기", 4, 1, 1, 1, List.of("minigame")),
            new Place("mini:kpop", "minigame", "강남 K-팝 포즈 챌린지", 4, 1, 1, 0, List.of("minigame")),
            new Place("mini:stairs", "minigame", "63빌딩 무한의 계단", 4, 1, 1, 0, List.of("minigame")),
            new Place("mini:conductor", "minigame", "예술의전당 지휘자", 4, 1, 1, 0, List.of("minigame")),
            new Place("mini:factory", "minigame", "가산 로봇 공장", 4, 1, 1, 0, List.of("minigame")),
            new Place("mini:parade", "minigame", "지구촌 축제 퍼레이드", 4, 1, 1, 0, List.of("minigame")),
            new Place("mini:locks", "minigame", "사랑의 자물쇠 찾기", 4, 1, 1, 0, List.of("minigame")),
            new Place("mini:homerun", "minigame", "잠실 홈런 더비", 4, 1, 1, 0, List.of("minigame")),
            new Place("world", "outdoor", "섬 바깥", 400, 30, 0, 0, List.of("fishing", "walk", "explore", "together")));

    static final Duration CACHE = Duration.ofSeconds(5);
    static final ZoneId KST = ZoneId.of("Asia/Seoul");

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final ObjectProvider<Island> island;
    private Clock clock = Clock.systemUTC();
    private volatile Snapshot cached;
    private volatile Map<String, Object> lastPlan = Map.of();

    /** 기계 전체 CPU 사용률 (0~1, 모르면 null) — 콘텐츠 인구 계획의 부하 단계 */
    static Double cpuLoad() {
        if (java.lang.management.ManagementFactory.getOperatingSystemMXBean() instanceof com.sun.management.OperatingSystemMXBean os) {
            double v = os.getCpuLoad();
            return v < 0 ? null : Math.round(v * 1000) / 1000.0;
        }
        return null;
    }

    /** 마지막으로 계산한 콘텐츠 인구 계획 (places() 를 부른 뒤 최신) */
    public Map<String, Object> plan() {
        places();
        return lastPlan;
    }

    record Snapshot(Instant at, List<Map<String, Object>> places) {
    }

    public AgentPlaces(JdbcClient db, AgentAccounts accounts, ObjectProvider<Island> island) {
        this.db = db;
        this.accounts = accounts;
        this.island = island;
    }

    void clock(Clock clock) {
        this.clock = clock;
        this.cached = null;
    }

    /** 장소 ID → 레지스트리 장소. 등록 안 된 실내는 종류만 붙인다 (space:* = 집, shop:* = 가게, mini:* = 미니게임) */
    static Place placeOf(String placeId) {
        if (placeId == null || placeId.isBlank()) return null;
        for (Place p : REGISTRY) if (p.placeId().equals(placeId)) return p;
        if (placeId.startsWith("space:")) return new Place(placeId, "home", "집 안", 6, 0, 0, 0, List.of("home"));
        if (placeId.startsWith("mini:")) return new Place(placeId, "minigame", placeId.substring(5), 4, 1, 1, 0, List.of("minigame"));
        if (placeId.startsWith("shop:")) return new Place(placeId, "shop", placeId.substring(5), 4, 0, 1, 0, List.of());
        return new Place(placeId, "other", placeId, 20, 0, 0, 0, List.of());
    }

    /** 시각 · 종류별 기본 수요 배율 (0.2~1.5). 카지노는 저녁, 가게 · 농장은 낮, 새벽은 모두 낮게 */
    static double timeFactor(String type, int hour) {
        boolean night = hour < 6;
        return switch (type) {
            case "casino" -> night ? 0.5 : hour >= 18 ? 1.5 : hour >= 12 ? 1.0 : 0.6;
            case "shop", "market" -> night ? 0.2 : hour >= 10 && hour < 21 ? 1.0 : 0.5;
            case "farm" -> night ? 0.2 : hour < 12 ? 1.2 : 0.9;
            case "minigame" -> night ? 0.4 : hour >= 15 ? 1.3 : 1.0;
            default -> night ? 0.5 : 1.0;
        };
    }

    /** 사람을 먼저: 이 장소에 둘 에이전트 수 */
    static int desiredAgents(Place p, int humans, int hour) {
        int room = Math.max(0, p.capacity() - Math.max(humans, p.humanReserve()));
        double crowd = humans >= Math.max(1, p.recommended()) ? 0.3 : humans > 0 ? 0.7 : 1.0;
        int want = (int) Math.round(p.recommended() * timeFactor(p.type(), hour) * crowd);
        int floor = hour < 6 ? 0 : p.minVisible();
        return Math.max(0, Math.min(room, Math.max(floor, want)));
    }

    /** 상태: FULL(사람 몫 빼고 자리 없음) · OVER(에이전트가 많음) · UNDER(더 보내도 됨) · OK */
    static String status(Place p, int humans, int agents, int desired) {
        if (humans + agents >= p.capacity()) return "FULL";
        if (agents > desired) return "OVER";
        if (agents < desired) return "UNDER";
        return "OK";
    }

    /** 실행기 · 관리자가 보는 장소 목록 (5초 캐시) */
    public List<Map<String, Object>> places() {
        Instant now = clock.instant();
        Snapshot s = cached;
        if (s != null && Duration.between(s.at(), now).compareTo(CACHE) < 0) return s.places();
        List<Map<String, Object>> list = compute(now);
        cached = new Snapshot(now, list);
        return list;
    }

    List<Map<String, Object>> compute(Instant now) {
        Island live = island.getIfAvailable();
        List<Island.PlaceSample> samples = live == null ? List.of() : live.placeSamples();
        Set<UUID> ids = new HashSet<>();
        samples.forEach(x -> ids.add(x.playerId()));
        Set<UUID> agents = accounts.agentIdsAmong(ids);
        Map<String, int[]> counts = new LinkedHashMap<>(); // [사람, 에이전트]
        for (Island.PlaceSample x : samples) {
            String key = x.place() == null ? "world" : x.place();
            counts.computeIfAbsent(key, k -> new int[2])[agents.contains(x.playerId()) ? 1 : 0]++;
        }
        Map<String, int[]> slots = slotCounts(now); // [전체, 사용 중]
        int hour = now.atZone(KST).getHour();
        List<Map<String, Object>> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (Place p : REGISTRY) {
            out.add(view(p, counts.get(p.placeId()), slots.get(p.placeId()), hour));
            seen.add(p.placeId());
        }
        // 등록 안 된 실내(집 등)는 사람이 있는 곳만: 집 하나하나를 다 늘어놓지 않는다
        Map<String, int[]> homes = new HashMap<>();
        for (var e : counts.entrySet()) {
            if (seen.contains(e.getKey())) continue;
            Place p = placeOf(e.getKey());
            if ("home".equals(p.type())) {
                int[] h = homes.computeIfAbsent("space:*", k -> new int[2]);
                h[0] += e.getValue()[0];
                h[1] += e.getValue()[1];
                continue;
            }
            out.add(view(p, e.getValue(), slots.get(e.getKey()), hour));
        }
        if (!homes.isEmpty()) {
            Place all = new Place("space:*", "home", "집 안 (전체)", 999, 0, 0, 0, List.of("home"));
            out.add(view(all, homes.get("space:*"), null, hour));
        }
        // 콘텐츠 인구 계획: 부하 단계로 활성 콘텐츠 수를 정하고, 활성 콘텐츠는 에이전트 3명 이상 (AgentContentPlan)
        Map<String, Object> stats = live == null ? Map.of() : live.tickStats();
        Double p99 = stats.get("p99Ms") instanceof Number n ? n.doubleValue() : null;
        lastPlan = AgentContentPlan.apply(out, AgentContentPlan.tier(p99, cpuLoad()), agents.size(), now);
        lastPlan.put("tickP99Ms", p99);
        lastPlan.put("cpu", cpuLoad());
        return List.copyOf(out);
    }

    private static Map<String, Object> view(Place p, int[] count, int[] slot, int hour) {
        int humans = count == null ? 0 : count[0], agents = count == null ? 0 : count[1];
        int desired = desiredAgents(p, humans, hour);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("placeId", p.placeId());
        m.put("type", p.type());
        m.put("displayName", p.displayName());
        m.put("capacity", p.capacity());
        m.put("humanReserve", p.humanReserve());
        m.put("humans", humans);
        m.put("agents", agents);
        m.put("desiredAgents", desired);
        m.put("need", desired - agents);
        m.put("status", status(p, humans, agents, desired));
        m.put("slots", slot == null ? 0 : slot[0]);
        m.put("freeSlots", slot == null ? 0 : Math.max(0, slot[0] - slot[1]));
        m.put("activities", p.activities());
        return m;
    }

    private Map<String, int[]> slotCounts(Instant now) {
        Map<String, int[]> out = new HashMap<>();
        db.sql("""
                SELECT s.place, count(*) AS total,
                       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM world_spot_reservations r WHERE r.spot_id=s.id AND r.lease_until > ?)) AS used
                FROM activity_spots s WHERE s.enabled GROUP BY s.place
                """).param(Timestamp.from(now)).query((rs, i) -> out.put(rs.getString(1), new int[] {rs.getInt(2), rs.getInt(3)})).list();
        return out;
    }

    /** 실행기용: 에이전트 계정만 */
    public Map<String, Object> forAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "AGENT_ONLY", "에이전트 계정만 사용할 수 있습니다.");
        List<Map<String, Object>> list = places();
        return Map.of("at", clock.instant().toString(), "places", list, "plan", lastPlan);
    }

    // ---------- 관리자 읽기 모델 (터미널 2 화면이 그대로 쓰는 DTO) ----------

    /** 콘텐츠 증거 활동 (선택 · 시작 · 완료 · 실패 · 화면 증거) */
    static final List<String> CONTENT = List.of("fishing", "farming", "casino", "minigame", "shopping", "buy_style", "story",
            "together", "home", "car_market");

    public Map<String, Object> adminView(int hours) {
        int h = Math.max(1, Math.min(24 * 7, hours));
        Instant now = clock.instant();
        Timestamp since = Timestamp.from(now.minus(Duration.ofHours(h)));
        List<Map<String, Object>> places = places();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("at", now.toString());
        out.put("hours", h);
        out.put("places", places);
        out.put("plan", lastPlan);
        out.put("content", content(since, now));
        out.put("casino", casino(since));
        out.put("ownership", ownership(since));
        out.put("placeHistory", placeHistory(since));
        out.put("warnings", warnings(places, since, now));
        return out;
    }

    private List<Map<String, Object>> content(Timestamp since, Instant now) {
        Map<String, Map<String, Object>> byActivity = new LinkedHashMap<>();
        for (String a : CONTENT) byActivity.put(a, emptyFunnel(a));
        db.sql("""
                SELECT r.activity,
                       count(*) AS selected,
                       count(*) FILTER (WHERE r.started_at IS NOT NULL) AS started,
                       count(*) FILTER (WHERE r.status='DONE') AS done,
                       count(*) FILTER (WHERE r.status='FAILED') AS failed,
                       count(*) FILTER (WHERE r.status='CANCELLED') AS cancelled,
                       count(*) FILTER (WHERE r.status='SELECTED' AND r.selected_at < ?) AS stuck,
                       count(*) FILTER (WHERE r.status='DONE' AND NOT EXISTS (SELECT 1 FROM agent_events e WHERE e.player_id=r.player_id
                                 AND e.correlation_id=r.action_key AND e.type='visibility.shown')) AS invisible,
                       max(e2.at) AS last_shown
                FROM agent_action_runs r
                LEFT JOIN LATERAL (SELECT max(e.occurred_at) AS at FROM agent_events e WHERE e.player_id=r.player_id
                                   AND e.correlation_id=r.action_key AND e.type='visibility.shown') e2 ON true
                WHERE r.selected_at >= ?
                GROUP BY r.activity
                """).params(Timestamp.from(now.minus(Duration.ofMinutes(10))), since).query((rs, i) -> {
            Map<String, Object> m = byActivity.computeIfAbsent(rs.getString("activity"), AgentPlaces::emptyFunnel);
            m.put("selected", rs.getLong("selected"));
            m.put("started", rs.getLong("started"));
            m.put("done", rs.getLong("done"));
            m.put("failed", rs.getLong("failed"));
            m.put("cancelled", rs.getLong("cancelled"));
            m.put("selectedNotStarted", rs.getLong("stuck"));
            m.put("doneButInvisible", rs.getLong("invisible"));
            Timestamp shown = rs.getTimestamp("last_shown");
            m.put("lastShownAt", shown == null ? null : shown.toInstant().toString());
            return m;
        }).list();
        return List.copyOf(byActivity.values());
    }

    private static Map<String, Object> emptyFunnel(String activity) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("activity", activity);
        m.put("selected", 0L);
        m.put("started", 0L);
        m.put("done", 0L);
        m.put("failed", 0L);
        m.put("cancelled", 0L);
        m.put("selectedNotStarted", 0L);
        m.put("doneButInvisible", 0L);
        m.put("lastShownAt", null);
        return m;
    }

    /** 에이전트 카지노 칩 사고팔기 원장 합계 (손익 = 판 칩 − 산 칩, 냥) */
    private Map<String, Object> casino(Timestamp since) {
        List<UUID> agents = agentIds();
        Map<String, Object> m = new LinkedHashMap<>();
        if (agents.isEmpty()) {
            m.put("players", 0);
            m.put("bought", 0L);
            m.put("sold", 0L);
            m.put("net", 0L);
            return m;
        }
        db.sql("""
                SELECT count(DISTINCT player_id) AS players,
                       COALESCE(sum(-amount) FILTER (WHERE reason_type='CASINO_CHIP_BUY'), 0) AS bought,
                       COALESCE(sum(amount) FILTER (WHERE reason_type='CASINO_CHIP_SELL'), 0) AS sold
                FROM coin_transactions WHERE created_at >= :since AND player_id IN (:ids)
                  AND reason_type IN ('CASINO_CHIP_BUY','CASINO_CHIP_SELL')
                """).param("since", since).param("ids", agents).query((rs, i) -> {
            m.put("players", rs.getInt("players"));
            m.put("bought", rs.getLong("bought"));
            m.put("sold", rs.getLong("sold"));
            m.put("net", rs.getLong("sold") - rs.getLong("bought"));
            return m;
        }).single();
        return m;
    }

    /** 집 · 차 · 옷 소유와 최근 실제 사용 (원장 · 실행기 화면 증거) */
    private Map<String, Object> ownership(Timestamp since) {
        List<UUID> agents = agentIds();
        Map<String, Object> m = new LinkedHashMap<>();
        if (agents.isEmpty()) return Map.of("agents", 0);
        m.put("agents", agents.size());
        m.put("homeOwners", count("SELECT count(DISTINCT owner_player_id) FROM owned_assets WHERE asset_type='PROPERTY' AND lifecycle_status='ACTIVE' AND owner_player_id IN (:ids)", agents));
        m.put("homeVisits", events("visibility.shown", since, agents, "home"));
        m.put("vehicleOwners", count("SELECT count(DISTINCT owner_player_id) FROM owned_assets WHERE asset_type='VEHICLE' AND lifecycle_status='ACTIVE' AND owner_player_id IN (:ids)", agents));
        m.put("vehicleRides", events("vehicle.used", since, agents));
        m.put("outfitChanges", events("visibility.shown", since, agents, "look"));
        m.put("carMarketPurchases", events("car_market.bought", since, agents));
        return m;
    }

    /** 장소별 실제 입장 기록 (실행기 상태 보고의 장소 · 기간 안) */
    private List<Map<String, Object>> placeHistory(Timestamp since) {
        return db.sql("""
                SELECT CASE WHEN place LIKE 'space:%' THEN 'space:*' ELSE COALESCE(place,'world') END AS p,
                       count(*) AS beats, count(DISTINCT player_id) AS agents, max(at) AS last_at
                FROM agent_heartbeats WHERE at >= ? GROUP BY 1 ORDER BY 2 DESC LIMIT 40
                """).param(since).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("placeId", rs.getString(1));
            m.put("beats", rs.getLong(2));
            m.put("agents", rs.getLong(3));
            m.put("lastAt", rs.getTimestamp(4).toInstant().toString());
            return m;
        }).list();
    }

    private List<Map<String, Object>> warnings(List<Map<String, Object>> places, Timestamp since, Instant now) {
        List<Map<String, Object>> w = new ArrayList<>();
        for (Map<String, Object> p : places) {
            if ("OVER".equals(p.get("status")) && ((Integer) p.get("humans")) > 0)
                w.add(warn("CROWDED_WITH_HUMANS", p.get("placeId") + " 에 사람이 있는데 에이전트가 많음", "에이전트가 다른 장소로 옮기는지 확인"));
        }
        long indoorBeats = db.sql("SELECT count(*) FROM agent_heartbeats WHERE at >= ? AND place IS NOT NULL AND place <> 'world'")
                .param(since).query(Long.class).single();
        long beats = db.sql("SELECT count(*) FROM agent_heartbeats WHERE at >= ?").param(since).query(Long.class).single();
        if (beats >= 50 && indoorBeats == 0)
            w.add(warn("ALL_WORLD", "모든 위치 기록이 world", "가게 · 카지노 · 미니게임 입장 시 장소 전송 확인"));
        long stuck = db.sql("SELECT count(*) FROM agent_action_runs WHERE status='SELECTED' AND selected_at >= ? AND selected_at < ?")
                .params(since, Timestamp.from(now.minus(Duration.ofMinutes(10)))).query(Long.class).single();
        if (stuck > 0) w.add(warn("SELECTED_NOT_STARTED", "선택했지만 실행 안 됨 " + stuck + "건", "실행기 로그 · 자리 예약 확인"));
        long locked = db.sql("SELECT count(*) FROM agent_action_runs WHERE activity='casino' AND failure_code='CONTENT_LOCKED' AND selected_at >= ?")
                .param(since).query(Long.class).single();
        if (locked >= 3) w.add(warn("CASINO_LOCKED", "카지노 잠금 실패 " + locked + "건", "입장 판정(shop:casino) · 카지노 운영 스위치 확인"));
        return w;
    }

    private static Map<String, Object> warn(String code, String title, String action) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("code", code);
        m.put("title", title);
        m.put("action", action);
        return m;
    }

    private List<UUID> agentIds() {
        return accounts.players().stream().map(p -> p.get("id")).filter(UUID.class::isInstance).map(UUID.class::cast).toList();
    }

    private long count(String sql, List<UUID> ids) {
        try {
            return db.sql(sql).param("ids", ids).query(Long.class).single();
        } catch (RuntimeException missing) {
            return 0; // 표가 없거나 열 이름이 다른 환경: 읽기 모델은 실패하지 않는다
        }
    }

    private long events(String type, Timestamp since, List<UUID> ids) {
        return db.sql("SELECT count(*) FROM agent_events WHERE type=:t AND occurred_at >= :since AND player_id IN (:ids)")
                .param("t", type).param("since", since).param("ids", ids).query(Long.class).single();
    }

    private long events(String type, Timestamp since, List<UUID> ids, String how) {
        return db.sql("SELECT count(*) FROM agent_events WHERE type=:t AND occurred_at >= :since AND player_id IN (:ids) AND payload->>'how'=:how")
                .param("t", type).param("since", since).param("ids", ids).param("how", how).query(Long.class).single();
    }
}
