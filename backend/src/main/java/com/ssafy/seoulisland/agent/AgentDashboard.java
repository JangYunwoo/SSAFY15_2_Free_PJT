package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * 관리자 대시보드 "에이전트 · 운영" 칸 (작업지시 6번 "대시보드에서 바로 보여야 할 정보").
 * 모두 실제 원장 · 섬 상태에서 센다 (추정 · 고정 값 없음):
 * <ul>
 *   <li>접속: 실제 사람 · 에이전트 · 관리자 · 시험 계정 · 손님 (계정 유형 accounts.account_type 기준)</li>
 *   <li>에이전트: 총원 한도 · 카드 수 · 지금 섬에 있는 수 · 외국인 비율(목표 30%) · 숫자 꼬리 닉네임 수</li>
 *   <li>콘텐츠: 장소별 사람 · 에이전트 · 3명 미만인 활성 콘텐츠</li>
 *   <li>이동: 이동 중 · 막힘 (AgentMovement)</li>
 *   <li>진행: 면허 · 집 · 차 · 메인 스토리 차수 분포</li>
 *   <li>실패: 최근 1시간 실패 수와 많이 난 실패 코드</li>
 * </ul>
 */
@Service
public class AgentDashboard {

    /** 작업지시 5번: 외국인 에이전트 목표 비율 */
    public static final double FOREIGN_TARGET = 0.30;
    static final int MIN_PER_CONTENT = 3;

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final ObjectProvider<AgentPlaces> places;
    private final ObjectProvider<AgentMovement> movement;
    private Clock clock = Clock.systemUTC();

    public AgentDashboard(JdbcClient db, AgentAccounts accounts, ObjectProvider<AgentPlaces> places, ObjectProvider<AgentMovement> movement) {
        this.db = db;
        this.accounts = accounts;
        this.places = places;
        this.movement = movement;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    /** livePlayers: 지금 섬에 있는 회원 player id (손님 제외), guests: 손님 수 */
    public Map<String, Object> summary(Collection<UUID> livePlayers, int guests) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("online", onlineByType(livePlayers, guests));
        out.put("agents", agents(livePlayers));
        out.put("content", content());
        out.put("movement", safe(() -> {
            AgentMovement m = movement.getIfAvailable();
            if (m == null) return null;
            Map<String, Object> s = m.summary();
            Map<String, Object> v = new LinkedHashMap<>();
            for (String k : List.of("online", "moving", "resting", "byMode", "stuckCount", "stuckLong", "crowded")) v.put(k, s.get(k));
            return v;
        }));
        out.put("progress", progress());
        out.put("failures", failures());
        return out;
    }

    /** 계정 유형별 지금 접속 (REAL_USER · AI_AGENT · ADMIN · TEST · 손님) */
    Map<String, Object> onlineByType(Collection<UUID> livePlayers, int guests) {
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, Long> by = new TreeMap<>();
        if (livePlayers != null && !livePlayers.isEmpty()) {
            db.sql("""
                    SELECT coalesce(a.account_type, 'REAL_USER'), count(*) FROM players p JOIN accounts a ON a.id = p.account_id
                    WHERE p.id IN (:ids) GROUP BY 1
                    """).param("ids", List.copyOf(livePlayers)).query((rs, i) -> by.put(rs.getString(1), rs.getLong(2))).list();
        }
        long agentsByCard = accounts.agentIdsAmong(livePlayers == null ? List.of() : livePlayers).size();
        long agents = Math.max(by.getOrDefault("AI_AGENT", 0L), agentsByCard); // 옛 계정(유형 칸 전) 에이전트도 카드로 센다
        long humans = Math.max(0, by.getOrDefault("REAL_USER", 0L) - Math.max(0, agentsByCard - by.getOrDefault("AI_AGENT", 0L)));
        out.put("humans", humans);
        out.put("agents", agents);
        out.put("admins", by.getOrDefault("ADMIN", 0L));
        out.put("test", by.getOrDefault("TEST", 0L));
        out.put("guests", guests);
        return out;
    }

    Map<String, Object> agents(Collection<UUID> livePlayers) {
        Map<String, Object> out = new LinkedHashMap<>();
        int cap = db.sql("SELECT population_target FROM agent_workforce WHERE id=1").query(Integer.class).optional().orElse(AgentRoster.POPULATION_MAX);
        long cards = db.sql("SELECT count(*) FROM agent_cards WHERE enabled").query(Long.class).single();
        long foreign = db.sql("SELECT count(*) FROM agent_cards WHERE enabled AND coalesce(card->>'locale', 'ko-KR') <> 'ko-KR'").query(Long.class).single();
        List<Map<String, Object>> agentPlayers = accounts.players();
        long digit = agentPlayers.stream().filter(a -> String.valueOf(a.get("nickname")).matches(".*\\d$")).count();
        out.put("cap", cap);
        out.put("capMax", AgentRoster.POPULATION_MAX);
        out.put("cards", cards);
        out.put("online", accounts.agentIdsAmong(livePlayers == null ? List.of() : livePlayers).size());
        out.put("foreign", foreign);
        out.put("foreignShare", cards == 0 ? 0.0 : Math.round(foreign * 1000.0 / cards) / 1000.0);
        out.put("foreignTarget", FOREIGN_TARGET);
        out.put("foreignTargetCount", (int) Math.round(cap * FOREIGN_TARGET));
        out.put("digitSuffixNicknames", digit);
        return out;
    }

    /** 장소별 지금 사람 · 에이전트 (실내 · 콘텐츠 기준) 와 3명 미만인 활성 콘텐츠 */
    Map<String, Object> content() {
        Map<String, Object> out = new LinkedHashMap<>();
        AgentPlaces p = places.getIfAvailable();
        List<Map<String, Object>> rows = new ArrayList<>();
        List<Map<String, Object>> under = new ArrayList<>();
        if (p != null) {
            for (Map<String, Object> r : safeList(p::places)) {
                if ("world".equals(r.get("placeId"))) continue;
                int humans = ((Number) r.get("humans")).intValue(), agents = ((Number) r.get("agents")).intValue();
                Map<String, Object> v = new LinkedHashMap<>();
                v.put("placeId", r.get("placeId"));
                v.put("name", r.get("displayName"));
                v.put("humans", humans);
                v.put("agents", agents);
                v.put("capacity", r.get("capacity"));
                rows.add(v);
                if (humans + agents > 0 && humans + agents < MIN_PER_CONTENT) under.add(v);
            }
        }
        rows.sort((a, b) -> Integer.compare(((Number) b.get("humans")).intValue() + ((Number) b.get("agents")).intValue(),
                ((Number) a.get("humans")).intValue() + ((Number) a.get("agents")).intValue()));
        out.put("places", rows);
        out.put("underMin", under);
        out.put("minPerContent", MIN_PER_CONTENT);
        return out;
    }

    Map<String, Object> progress() {
        Map<String, Object> out = new LinkedHashMap<>();
        List<UUID> ids = accounts.players().stream().map(a -> (UUID) a.get("playerId")).toList();
        out.put("agents", ids.size());
        if (ids.isEmpty()) {
            for (String k : List.of("licensed", "homeOwners", "carOwners", "listedCars")) out.put(k, 0);
            out.put("storyChapters", Map.of());
            return out;
        }
        out.put("licensed", db.sql("SELECT count(*) FROM player_driving_licenses WHERE player_id IN (:ids)").param("ids", ids).query(Long.class).single());
        out.put("homeOwners", db.sql("""
                SELECT count(DISTINCT owner_player_id) FROM owned_assets WHERE owner_player_id IN (:ids) AND asset_type='PROPERTY' AND lifecycle_status='ACTIVE'
                """).param("ids", ids).query(Long.class).single());
        out.put("carOwners", db.sql("""
                SELECT count(DISTINCT owner_player_id) FROM owned_assets WHERE owner_player_id IN (:ids) AND asset_type IN ('VEHICLE','DRAWN_VEHICLE')
                  AND lifecycle_status='ACTIVE'
                """).param("ids", ids).query(Long.class).single());
        out.put("listedCars", db.sql("SELECT count(*) FROM vehicle_listings WHERE seller_player_id IN (:ids) AND status='ACTIVE'")
                .param("ids", ids).query(Long.class).single());
        Map<String, Long> chapters = new TreeMap<>();
        db.sql("SELECT current_chapter, status, count(*) FROM main_story_progress WHERE player_id IN (:ids) GROUP BY 1, 2").param("ids", ids)
                .query((rs, i) -> chapters.merge("COMPLETED".equals(rs.getString(2)) ? "완료" : rs.getInt(1) + "차", rs.getLong(3), Long::sum)).list();
        out.put("storyChapters", chapters);
        return out;
    }

    Map<String, Object> failures() {
        Map<String, Object> out = new LinkedHashMap<>();
        Timestamp hour = Timestamp.from(clock.instant().minus(Duration.ofHours(1)));
        out.put("lastHour", db.sql("SELECT count(*) FROM agent_action_runs WHERE status='FAILED' AND selected_at >= ?").param(hour).query(Long.class).single());
        out.put("top", db.sql("""
                SELECT activity, coalesce(failure_code, '?'), count(*) FROM agent_action_runs WHERE status='FAILED' AND selected_at >= ?
                GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 5
                """).param(hour).query((rs, i) -> Map.<String, Object>of("activity", AgentBoard.label(rs.getString(1)), "failure", rs.getString(2),
                "count", rs.getLong(3))).list());
        return out;
    }

    private static <T> T safe(java.util.function.Supplier<T> s) {
        try {
            return s.get();
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static List<Map<String, Object>> safeList(java.util.function.Supplier<List<Map<String, Object>>> s) {
        List<Map<String, Object>> v = safe(s);
        return v == null ? List.of() : v;
    }

    static Set<String> keys() {
        return Set.of("online", "agents", "content", "movement", "progress", "failures");
    }
}
