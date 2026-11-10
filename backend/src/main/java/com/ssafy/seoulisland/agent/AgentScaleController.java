package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 대규모 실행 관찰 (로드맵 10단계): 에이전트별 AI 비용(프롬프트 글자 수) · 지연 · 오류 · 캐시 · 건너뜀, 우선순위별 수, 지금 줄 길이.
 *
 * <pre>
 * GET /api/v1/admin/agents/ai-usage?hours=24
 * </pre>
 */
@RestController
public class AgentScaleController {

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final AgentAiGate gate;
    private final AgentMovement movement;
    private final AdminGuard admins;

    public AgentScaleController(JdbcClient db, AgentAccounts accounts, AgentAiGate gate, AgentMovement movement, AdminGuard admins) {
        this.db = db;
        this.accounts = accounts;
        this.gate = gate;
        this.movement = movement;
        this.admins = admins;
    }

    @GetMapping("/api/v1/admin/agents/ai-usage")
    public Map<String, Object> usage(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "24") int hours) {
        admins.require(me.accountId());
        int window = Math.max(1, Math.min(24 * 30, hours));
        Timestamp since = Timestamp.from(Instant.now().minus(Duration.ofHours(window)));
        Map<UUID, String> names = new LinkedHashMap<>();
        for (Map<String, Object> a : accounts.players()) names.put((UUID) a.get("playerId"), (String) a.get("nickname"));
        List<Map<String, Object>> rows = db.sql("""
                SELECT player_id, count(*) AS calls, count(*) FILTER (WHERE cached) AS cache_hits, count(*) FILTER (WHERE skipped) AS skipped,
                       count(*) FILTER (WHERE ok) AS successes, count(*) FILTER (WHERE NOT ok AND NOT skipped) AS errors, coalesce(sum(prompt_chars),0) AS chars,
                       coalesce(avg(latency_ms) FILTER (WHERE NOT cached),0) AS avg_ms,
                       coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE NOT cached),0) AS p95_ms,
                       count(*) FILTER (WHERE priority='HIGH') AS high, count(*) FILTER (WHERE priority='NORMAL') AS normal,
                       count(*) FILTER (WHERE priority='LOW') AS low
                FROM agent_ai_calls WHERE created_at >= ? GROUP BY player_id
                """).param(since).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            UUID id = rs.getObject("player_id", UUID.class);
            m.put("playerId", id);
            m.put("nickname", id == null ? "(관리자 명령)" : names.getOrDefault(id, "?"));
            m.put("calls", rs.getLong("calls"));
            m.put("cacheHits", rs.getLong("cache_hits"));
            m.put("skipped", rs.getLong("skipped"));
            m.put("successes", rs.getLong("successes"));
            m.put("errors", rs.getLong("errors"));
            long attempted = rs.getLong("successes") + rs.getLong("errors");
            m.put("failureRate", attempted == 0 ? 0d : rs.getLong("errors") / (double) attempted);
            m.put("promptChars", rs.getLong("chars"));
            m.put("avgLatencyMs", Math.round(rs.getDouble("avg_ms")));
            m.put("p95LatencyMs", Math.round(rs.getDouble("p95_ms")));
            m.put("byPriority", Map.of("HIGH", rs.getLong("high"), "NORMAL", rs.getLong("normal"), "LOW", rs.getLong("low")));
            return m;
        }).list();
        Map<String, Object> summary = db.sql("""
                SELECT count(*) AS calls, count(*) FILTER (WHERE ok) AS successes,
                       count(*) FILTER (WHERE skipped) AS skipped,
                       count(*) FILTER (WHERE NOT ok AND NOT skipped) AS errors,
                       coalesce(avg(latency_ms) FILTER (WHERE latency_ms IS NOT NULL AND NOT cached),0) AS avg_ms,
                       coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)
                           FILTER (WHERE latency_ms IS NOT NULL AND NOT cached),0) AS p95_ms
                FROM agent_ai_calls WHERE created_at >= ?
                """).param(since).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            long successes = rs.getLong("successes"), errors = rs.getLong("errors"), attempted = successes + errors;
            m.put("calls", rs.getLong("calls"));
            m.put("successes", successes);
            m.put("skipped", rs.getLong("skipped"));
            m.put("errors", errors);
            m.put("successRate", attempted == 0 ? 0d : successes / (double) attempted);
            m.put("failureRate", attempted == 0 ? 0d : errors / (double) attempted);
            m.put("avgLatencyMs", Math.round(rs.getDouble("avg_ms")));
            m.put("p95LatencyMs", Math.round(rs.getDouble("p95_ms")));
            return m;
        }).single();
        List<Map<String, Object>> failures = db.sql("""
                SELECT failure, count(*) AS count FROM agent_ai_calls
                WHERE created_at >= ? AND NOT ok AND failure IS NOT NULL
                GROUP BY failure ORDER BY count(*) DESC, failure LIMIT 8
                """).param(since).query((rs, i) -> Map.<String, Object>of(
                        "reason", rs.getString("failure"), "count", rs.getLong("count"))).list();
        Map<String, Object> movementNow = movement.summary();
        summary.put("stuckAgents", movementNow.get("stuckCount"));
        summary.put("stuckLong", movementNow.get("stuckLong"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("windowHours", window);
        out.put("waitingNow", gate.waiting());
        out.put("summary", summary);
        out.put("gate", gate.status());
        out.put("failures", failures);
        out.put("agents", rows);
        return out;
    }
}
