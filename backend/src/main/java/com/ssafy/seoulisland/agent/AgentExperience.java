package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * AI 시민 경험 읽기 ({@value #VERSION}, docs/agents/ai-citizen-experience-resume.md 2절 · ai-citizen-experience-home-production.md).
 *
 * <p>새 표가 아니다. 이미 있는 행동 기록({@code agent_action_runs}) · 판단 기록({@code agent_decisions}) · 코인 원장({@code coin_transactions})을
 * 실행기가 다음 판단 입력에 쓸 수 있게 자기 계정 것만 읽어 준다.
 * <ul>
 *   <li>로그인한 에이전트 자신의 행동만 (다른 시민 · 유저 기록은 쿼리에 없다).</li>
 *   <li>끝난 행동(DONE · FAILED)만 경험으로. 진행 중 · 취소는 건수만 (취소는 실패가 아니다).</li>
 *   <li>보상은 그 행동이 진행된 시간 안의 원장 중 그 활동에 속하는 사유만. 행동이 끝난 뒤 원장 · 다른 사유는 보상으로 세지 않는다.</li>
 *   <li>자유 글(detail) · 실행기가 보고한 coins(서버 사실 아님) · 증거 원문은 내보내지 않는다.</li>
 * </ul>
 *
 * <p>v2 (운영 SHADOW 에서 발견: v1 은 최근 40건만 → 하루 170건 넘게 움직이는 시민은 약 40분만 보였다). 24시간 안에서 한 번의 쿼리로
 * 최근 {@value #RECENT}건 + 요청한 활동(최대 {@value #MAX_ACTIVITIES}개)마다 최근 실패 {@value #PER_ACTIVITY_FAILED}건 · 최근 성공
 * {@value #PER_ACTIVITY_DONE}건 + 목표(goalKey) 판단에서 나온 행동 활동별 {@value #PER_GOAL}건을 고른다. 24시간 안 스캔은
 * 끝난 시각 최신순 {@value #SCAN_CAP}행까지 (넘으면 {@code scan.capped=true}). 보상도 같은 쿼리에서 (N+1 없음).
 */
@Service
public class AgentExperience {

    static final String VERSION = "agent-experience-v2";
    static final int MAX_HOURS = 24;
    static final int MAX_LIMIT = 60;
    static final int SCAN_CAP = 2000;
    static final int RECENT = 20;
    static final int PER_ACTIVITY_FAILED = 3;
    static final int PER_ACTIVITY_DONE = 2;
    static final int PER_GOAL = 5;
    static final int MAX_ACTIVITIES = 8;
    static final Pattern ACTIVITY = Pattern.compile("[a-z][a-z0-9_:-]{0,39}");
    static final Pattern GOAL = Pattern.compile("[a-z][a-z0-9_.:-]{0,79}");

    /** 활동 → 그 활동의 보상으로 볼 원장 사유. 여기 없는 활동은 보상 칸이 비고 원장은 otherCoins 로만 */
    static final Map<String, Set<String>> REWARD_REASONS = Map.of(
            "fishing", Set.of("FISH_COLLECTION_REWARD", "FISHING_BOAT_FEE"),
            "sell", Set.of("FISH_SALE"),
            "ai_buy_home", Set.of("PROPERTY_BUY"),
            "home_buy", Set.of("PROPERTY_BUY"));

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private Clock clock = Clock.systemUTC();

    public AgentExperience(JdbcClient db, AgentAccounts accounts) {
        this.db = db;
        this.accounts = accounts;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public Map<String, Object> mine(UUID playerId, int hours, int limit) {
        return mine(playerId, hours, limit, null, null);
    }

    public Map<String, Object> mine(UUID playerId, int hours, int limit, String activities, String goalKey) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
        int h = Math.max(1, Math.min(MAX_HOURS, hours));
        int n = Math.max(1, Math.min(MAX_LIMIT, limit));
        List<String> acts = activities == null ? List.of() : Arrays.stream(activities.split(",")).map(String::trim)
                .filter(a -> ACTIVITY.matcher(a).matches()).distinct().limit(MAX_ACTIVITIES).toList();
        String goal = goalKey != null && GOAL.matcher(goalKey).matches() ? goalKey : null;
        Instant now = clock.instant();
        Timestamp since = Timestamp.from(now.minus(Duration.ofHours(h)));
        long t0 = System.nanoTime();
        // 활동 목록은 자리표시(?)로만 (형식 검사를 통과한 값도 SQL 글에 넣지 않는다). 없으면 그 몫은 비활성
        String actList = acts.isEmpty() ? "NULL" : String.join(",", Collections.nCopies(acts.size(), "?"));
        List<Object> params = new ArrayList<>(List.of(playerId, since, Timestamp.from(now), SCAN_CAP, playerId, RECENT));
        params.addAll(acts);
        params.add(PER_ACTIVITY_FAILED);
        params.addAll(acts);
        params.add(PER_ACTIVITY_DONE);
        params.add(goal == null ? "" : goal);
        params.add(PER_GOAL);
        params.add(n);
        params.add(playerId);
        long[] scanned = {0};
        List<Map<String, Object>> items = db.sql("""
                WITH w AS (
                  SELECT r.id, r.action_key, r.activity, r.source, r.status, r.failure_code, r.failure_class, r.recovery, r.decision_id,
                         r.correlation_id, r.world_state_version, r.selected_at, r.started_at, r.finished_at
                  FROM agent_action_runs r
                  WHERE r.player_id = ? AND r.status IN ('DONE','FAILED') AND r.finished_at IS NOT NULL
                    AND r.finished_at >= ? AND r.finished_at <= ?
                  ORDER BY r.finished_at DESC, r.id DESC LIMIT ?
                ), ranked AS (
                  SELECT w.*, d.goal_key,
                         row_number() OVER (ORDER BY w.finished_at DESC, w.id DESC) AS recent_rank,
                         row_number() OVER (PARTITION BY w.activity, w.status ORDER BY w.finished_at DESC, w.id DESC) AS kind_rank,
                         row_number() OVER (PARTITION BY d.goal_key, w.activity ORDER BY w.finished_at DESC, w.id DESC) AS goal_rank,
                         count(*) OVER () AS scanned
                  FROM w LEFT JOIN agent_decisions d ON d.id = w.decision_id AND d.player_id = ?
                ), picked AS (
                  SELECT * FROM ranked
                  WHERE recent_rank <= ?
                     OR (status = 'FAILED' AND activity IN (%1$s) AND kind_rank <= ?)
                     OR (status = 'DONE' AND activity IN (%1$s) AND kind_rank <= ?)
                     OR (goal_key = ? AND goal_rank <= ?)
                  ORDER BY finished_at DESC, id DESC LIMIT ?
                )
                SELECT p.*, (SELECT string_agg(x.reason_type || ':' || x.s, ',' ORDER BY x.reason_type) FROM (
                         SELECT t.reason_type, sum(t.amount) AS s FROM coin_transactions t
                         WHERE t.player_id = CAST(? AS uuid) AND t.created_at >= coalesce(p.started_at, p.selected_at) AND t.created_at <= p.finished_at
                         GROUP BY t.reason_type) x) AS reasons
                FROM picked p
                ORDER BY p.finished_at DESC, p.id DESC
                """.formatted(actList)).params(params).query((rs, i) -> {
            scanned[0] = rs.getLong("scanned");
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("actionKey", rs.getObject("action_key", UUID.class));
            m.put("activity", rs.getString("activity"));
            m.put("policy", "ai".equals(rs.getString("source")) ? "AI" : "RULE");
            m.put("source", rs.getString("source"));
            m.put("status", rs.getString("status"));
            m.put("failureCode", rs.getString("failure_code"));
            m.put("failureClass", rs.getString("failure_class"));
            m.put("recovery", rs.getString("recovery"));
            long decision = rs.getLong("decision_id");
            m.put("decisionId", rs.wasNull() ? null : decision);
            m.put("correlationId", rs.getObject("correlation_id", UUID.class));
            long wsv = rs.getLong("world_state_version");
            m.put("worldStateVersion", rs.wasNull() ? null : wsv);
            m.put("goalKey", rs.getString("goal_key"));
            m.put("selectedAt", instant(rs.getTimestamp("selected_at")));
            m.put("startedAt", instant(rs.getTimestamp("started_at")));
            m.put("finishedAt", instant(rs.getTimestamp("finished_at")));
            rewards(m, rs.getString("reasons"));
            return m;
        }).list();
        Map<String, Object> counts = db.sql("""
                SELECT count(*) FILTER (WHERE status IN ('SELECTED','STARTED','RUNNING')) AS open,
                       count(*) FILTER (WHERE status = 'CANCELLED' AND coalesce(finished_at, updated_at) >= ?) AS cancelled
                FROM agent_action_runs WHERE player_id = ? AND selected_at >= ?
                """).params(since, playerId, since).query((rs, i) -> Map.<String, Object>of("open", rs.getLong(1), "cancelled", rs.getLong(2)))
                .single();
        // 문제 C: 24시간 안 끝난 행동 수 (상한 SCAN_CAP 까지 센 값). 고른 항목이 없어도 정확하게 (DB 내부 스캔 행 수가 아님)
        long finished = db.sql("""
                SELECT count(*) FROM (SELECT 1 FROM agent_action_runs WHERE player_id = ? AND status IN ('DONE','FAILED')
                  AND finished_at IS NOT NULL AND finished_at >= ? AND finished_at <= ? LIMIT ?) x
                """).params(playerId, since, Timestamp.from(now), SCAN_CAP).query(Long.class).single();
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("windowHours", h);
        stats.put("windowFrom", since.toInstant());
        stats.put("windowTo", now);
        stats.put("finishedInWindow", finished);
        stats.put("finishedCap", SCAN_CAP);
        stats.put("capped", finished >= SCAN_CAP);
        stats.put("returned", items.size());
        stats.put("limit", n);
        stats.put("limitReached", items.size() >= n);
        // 예전 이름 (v2 초판 호환): rows = finishedInWindow
        Map<String, Object> scan = new LinkedHashMap<>();
        scan.put("rows", finished);
        scan.put("capped", finished >= SCAN_CAP);
        scan.put("activities", acts);
        scan.put("goalKey", goal);
        scan.put("elapsedMs", (System.nanoTime() - t0) / 1_000_000);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("schema", VERSION);
        out.put("playerId", playerId);
        out.put("observedAt", now);
        out.put("windowHours", h);
        out.put("items", items);
        out.put("scan", scan);
        out.put("stats", stats);
        out.put("openActions", counts.get("open"));
        out.put("cancelledActions", counts.get("cancelled"));
        return out;
    }

    /** 원장 사유 합 "REASON:금액,…" → 그 활동 사유는 rewards, 나머지는 otherCoins 합 */
    static void rewards(Map<String, Object> m, String reasons) {
        Set<String> mineReasons = REWARD_REASONS.getOrDefault(String.valueOf(m.get("activity")), Set.of());
        Map<String, Object> rewards = new LinkedHashMap<>();
        long other = 0;
        if (reasons != null && !reasons.isBlank()) {
            for (String part : reasons.split(",")) {
                int at = part.lastIndexOf(':');
                if (at <= 0) continue;
                String reason = part.substring(0, at);
                long amount = Long.parseLong(part.substring(at + 1));
                if (mineReasons.contains(reason)) rewards.put(reason, amount);
                else other += amount;
            }
        }
        m.put("rewards", rewards);
        m.put("otherCoins", other);
    }

    private static Instant instant(Timestamp t) {
        return t == null ? null : t.toInstant();
    }
}
