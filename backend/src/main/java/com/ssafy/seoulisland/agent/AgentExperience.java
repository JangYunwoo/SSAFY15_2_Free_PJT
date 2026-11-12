package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * AI 시민 경험 읽기 ({@value #VERSION}, docs/agents/ai-citizen-experience-resume.md 2절).
 *
 * <p>새 표가 아니다. 이미 있는 행동 기록({@code agent_action_runs}) · 판단 기록({@code agent_decisions}) · 코인 원장({@code coin_transactions})을
 * 실행기가 다음 판단 입력에 쓸 수 있게 자기 계정 것만 읽어 준다.
 * <ul>
 *   <li>로그인한 에이전트 자신의 행동만 (다른 시민 · 유저 기록은 쿼리에 없다).</li>
 *   <li>끝난 행동(DONE · FAILED)만 경험으로. 진행 중 · 취소는 건수만 (취소는 실패가 아니다).</li>
 *   <li>보상은 그 행동이 진행된 시간 안의 원장 중 그 활동에 속하는 사유만. 행동이 끝난 뒤 원장 · 다른 사유는 보상으로 세지 않는다.</li>
 *   <li>자유 글(detail) · 실행기가 보고한 coins(서버 사실 아님) · 증거 원문은 내보내지 않는다.</li>
 * </ul>
 */
@Service
public class AgentExperience {

    static final String VERSION = "agent-experience-v1";
    static final int MAX_HOURS = 24;
    static final int MAX_LIMIT = 40;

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
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
        int h = Math.max(1, Math.min(MAX_HOURS, hours));
        int n = Math.max(1, Math.min(MAX_LIMIT, limit));
        Instant now = clock.instant();
        Timestamp since = Timestamp.from(now.minus(Duration.ofHours(h)));
        List<Map<String, Object>> items = db.sql("""
                SELECT r.action_key, r.activity, r.source, r.status, r.failure_code, r.failure_class, r.recovery,
                       r.decision_id, r.correlation_id, r.world_state_version, r.selected_at, r.started_at, r.finished_at,
                       d.goal_key
                FROM agent_action_runs r
                LEFT JOIN agent_decisions d ON d.id = r.decision_id AND d.player_id = r.player_id
                WHERE r.player_id = ? AND r.status IN ('DONE','FAILED') AND r.finished_at IS NOT NULL AND r.finished_at >= ?
                ORDER BY r.finished_at DESC, r.id DESC LIMIT ?
                """).params(playerId, since, n).query((rs, i) -> {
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
            return m;
        }).list();
        for (Map<String, Object> m : items) rewards(playerId, m);
        Map<String, Object> counts = db.sql("""
                SELECT count(*) FILTER (WHERE status IN ('SELECTED','STARTED','RUNNING')) AS open,
                       count(*) FILTER (WHERE status = 'CANCELLED' AND coalesce(finished_at, updated_at) >= ?) AS cancelled
                FROM agent_action_runs WHERE player_id = ? AND selected_at >= ?
                """).params(since, playerId, since).query((rs, i) -> Map.<String, Object>of("open", rs.getLong(1), "cancelled", rs.getLong(2)))
                .single();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("schema", VERSION);
        out.put("playerId", playerId);
        out.put("observedAt", now);
        out.put("windowHours", h);
        out.put("items", items);
        out.put("openActions", counts.get("open"));
        out.put("cancelledActions", counts.get("cancelled"));
        return out;
    }

    /** 행동 시간(started_at ~ finished_at) 안의 원장: 그 활동 사유는 rewards, 나머지는 otherCoins 합 */
    private void rewards(UUID playerId, Map<String, Object> m) {
        Instant from = m.get("startedAt") instanceof Instant s ? s : (Instant) m.get("selectedAt");
        Instant to = (Instant) m.get("finishedAt");
        Set<String> mineReasons = REWARD_REASONS.getOrDefault(String.valueOf(m.get("activity")), Set.of());
        Map<String, Object> rewards = new LinkedHashMap<>();
        long other = 0;
        List<Object[]> rows = new ArrayList<>();
        if (from != null && to != null && !to.isBefore(from)) {
            rows = db.sql("""
                    SELECT reason_type, sum(amount) FROM coin_transactions
                    WHERE player_id = ? AND created_at >= ? AND created_at <= ? GROUP BY reason_type ORDER BY reason_type
                    """).params(playerId, Timestamp.from(from), Timestamp.from(to))
                    .query((rs, i) -> new Object[] {rs.getString(1), rs.getLong(2)}).list();
        }
        for (Object[] r : rows) {
            if (mineReasons.contains((String) r[0])) rewards.put((String) r[0], r[1]);
            else other += (Long) r[1];
        }
        m.put("rewards", rewards);
        m.put("otherCoins", other);
    }

    private static Instant instant(Timestamp t) {
        return t == null ? null : t.toInstant();
    }
}
