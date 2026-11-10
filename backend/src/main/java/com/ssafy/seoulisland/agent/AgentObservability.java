package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자용 읽기 API (docs/agents/core-contract.md "관측 API"). 터미널 2 관리자 화면이 소비한다.
 *
 * <ul>
 *   <li>목록: 현재 행동 · 현재 목표 · 진행률 · 문제 수. 서버 페이지네이션 · 검색 · 필터 · 안정된 정렬 (같은 값이면 playerId).</li>
 *   <li>상세: "현재 하는 일 → 이유 → 다음 행동" 과 최근 실패 · lease · AI 모드.</li>
 *   <li>행동 기록: 선택 · 시작 · 진행 · 완료 · 실패 · 취소를 분리하고 증거 수준(서버 원장 / 월드)을 따로 보인다.</li>
 *   <li>판단 기록: 구조화된 근거만 (원문 추론 · 프롬프트 없음).</li>
 * </ul>
 * 50명 기준: 목록은 에이전트 수와 무관하게 쿼리 5개로 만든다.
 */
@Service
public class AgentObservability {

    static final Set<String> FILTERS = Set.of("all", "attention", "failing", "running", "idle", "offline");
    static final Set<String> SORTS = Set.of("nickname", "problems", "updated");
    static final Set<String> ACTION_STATUSES = Set.of("SELECTED", "STARTED", "RUNNING", "DONE", "FAILED", "CANCELLED");
    static final Duration WINDOW = Duration.ofHours(24);
    static final Duration ONLINE = Duration.ofMinutes(3);

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final AgentLeases leases;
    private final AgentAiGate gate;
    private final JsonMapper json;
    private Clock clock = Clock.systemUTC();

    public AgentObservability(JdbcClient db, AgentAccounts accounts, AgentLeases leases, AgentAiGate gate, JsonMapper json) {
        this.db = db;
        this.accounts = accounts;
        this.leases = leases;
        this.gate = gate;
        this.json = json;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    static int size(int size) {
        return Math.max(1, Math.min(100, size));
    }

    static int page(int page) {
        return Math.max(0, page);
    }

    // ---------- 목록 ----------

    public Map<String, Object> list(int page, int size, String q, String filter, String sort) {
        String f = filter == null || filter.isBlank() ? "all" : filter;
        String s = sort == null || sort.isBlank() ? "nickname" : sort;
        if (!FILTERS.contains(f)) throw new ApiProblem(400, "INVALID_FILTER", "filter 는 " + FILTERS + " 중 하나입니다.");
        if (!SORTS.contains(s)) throw new ApiProblem(400, "INVALID_SORT", "sort 는 " + SORTS + " 중 하나입니다.");
        Instant now = clock.instant();
        List<Map<String, Object>> agents = accounts.players();
        List<UUID> ids = agents.stream().map(a -> (UUID) a.get("playerId")).toList();
        Map<UUID, Map<String, Object>> rows = summaries(ids, now);
        String needle = q == null ? "" : q.strip().toLowerCase(Locale.ROOT);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> a : agents) {
            String nick = String.valueOf(a.get("nickname"));
            if (!needle.isEmpty() && !nick.toLowerCase(Locale.ROOT).contains(needle)) continue;
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("playerId", a.get("playerId"));
            row.put("nickname", nick);
            row.putAll(rows.getOrDefault((UUID) a.get("playerId"), Map.of()));
            if (matches(row, f)) items.add(row);
        }
        Comparator<Map<String, Object>> byId = Comparator.comparing(r -> String.valueOf(r.get("playerId")));
        Comparator<Map<String, Object>> order = switch (s) {
            case "problems" -> Comparator.<Map<String, Object>>comparingLong(r -> -((Number) ((Map<?, ?>) r.get("problems")).get("count")).longValue())
                    .thenComparing(r -> String.valueOf(r.get("nickname"))).thenComparing(byId);
            case "updated" -> Comparator.<Map<String, Object>, Instant>comparing(r -> (Instant) r.get("lastSeenAt"),
                    Comparator.nullsLast(Comparator.reverseOrder())).thenComparing(byId);
            default -> Comparator.<Map<String, Object>, String>comparing(r -> String.valueOf(r.get("nickname"))).thenComparing(byId);
        };
        items.sort(order);
        int p = page(page), n = size(size);
        int from = Math.min(items.size(), p * n), to = Math.min(items.size(), from + n);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("page", p);
        out.put("size", n);
        out.put("total", items.size());
        out.put("filter", f);
        out.put("sort", s);
        out.put("aiMode", gate.status().get("mode"));
        out.put("items", items.subList(from, to));
        return out;
    }

    static boolean matches(Map<String, Object> row, String filter) {
        Map<?, ?> problems = (Map<?, ?>) row.get("problems");
        Map<?, ?> action = (Map<?, ?>) row.get("currentAction");
        boolean online = Boolean.TRUE.equals(row.get("online"));
        return switch (filter) {
            case "attention" -> Boolean.TRUE.equals(problems.get("attention"));
            case "failing" -> ((Number) problems.get("failed")).longValue() > 0;
            case "running" -> action != null && Set.of("SELECTED", "STARTED", "RUNNING").contains(action.get("status"));
            case "idle" -> online && (action == null || !Set.of("SELECTED", "STARTED", "RUNNING").contains(action.get("status")));
            case "offline" -> !online;
            default -> true;
        };
    }

    /** 에이전트 여럿의 요약을 한 번에 (쿼리 5개) */
    Map<UUID, Map<String, Object>> summaries(List<UUID> ids, Instant now) {
        Map<UUID, Map<String, Object>> out = new HashMap<>();
        if (ids.isEmpty()) return out;
        for (UUID id : ids) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("online", false);
            m.put("lastSeenAt", null);
            m.put("currentAction", null);
            m.put("currentGoal", null);
            m.put("problems", problems(0, 0, List.of()));
            m.put("lease", null);
            out.put(id, m);
        }
        Timestamp since = Timestamp.from(now.minus(WINDOW));
        db.sql("""
                SELECT DISTINCT ON (player_id) player_id, action_key, activity, status, selected_at, updated_at, evidence_level
                FROM agent_action_runs WHERE player_id IN (:ids) ORDER BY player_id, selected_at DESC, id DESC
                """).param("ids", ids).query((rs, i) -> {
            Map<String, Object> a = new LinkedHashMap<>();
            a.put("actionKey", rs.getObject(2, UUID.class));
            a.put("activity", rs.getString(3));
            a.put("status", rs.getString(4));
            a.put("outcome", outcome(rs.getString(4), rs.getString(7)));
            a.put("since", rs.getTimestamp(5).toInstant());
            a.put("updatedAt", rs.getTimestamp(6).toInstant());
            out.get(rs.getObject(1, UUID.class)).put("currentAction", a);
            return 1;
        }).list();
        db.sql("""
                SELECT DISTINCT ON (player_id) player_id, goal_key, title, status, progress, updated_at FROM agent_goals
                WHERE player_id IN (:ids) AND status IN ('ACTIVE','BLOCKED')
                ORDER BY player_id, CASE level WHEN 'short' THEN 0 WHEN 'mid' THEN 1 ELSE 2 END, priority DESC, goal_key
                """).param("ids", ids).query((rs, i) -> {
            Map<String, Object> g = new LinkedHashMap<>();
            g.put("key", rs.getString(2));
            g.put("title", rs.getString(3));
            g.put("status", rs.getString(4));
            g.put("progress", rs.getDouble(5));
            g.put("lastProgressAt", rs.getTimestamp(6).toInstant());
            out.get(rs.getObject(1, UUID.class)).put("currentGoal", g);
            return 1;
        }).list();
        db.sql("""
                SELECT DISTINCT ON (player_id) player_id, at, state FROM agent_heartbeats WHERE player_id IN (:ids)
                ORDER BY player_id, at DESC, id DESC
                """).param("ids", ids).query((rs, i) -> {
            Instant at = rs.getTimestamp(2).toInstant();
            Map<String, Object> m = out.get(rs.getObject(1, UUID.class));
            m.put("lastSeenAt", at);
            m.put("online", Duration.between(at, now).compareTo(ONLINE) <= 0 && !"offline".equals(rs.getString(3)));
            return 1;
        }).list();
        Map<UUID, List<AgentEvaluation.Action>> recent = new HashMap<>();
        db.sql("""
                SELECT player_id, selected_at, activity, source, status, attempts, failure_code, dedupe_key, replays, failure_class,
                       evidence_level, started_at
                FROM agent_action_runs WHERE player_id IN (:ids) AND selected_at >= :since ORDER BY player_id, selected_at, id
                """).param("ids", ids).param("since", since).query((rs, i) -> {
            recent.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>()).add(new AgentEvaluation.Action(
                    rs.getTimestamp(2).toInstant(), rs.getString(3), rs.getString(4), rs.getString(5), rs.getInt(6), rs.getString(7),
                    rs.getString(8), rs.getInt(9), rs.getString(10), rs.getString(11),
                    rs.getTimestamp(12) == null ? null : rs.getTimestamp(12).toInstant()));
            return 1;
        }).list();
        recent.forEach((id, actions) -> {
            long failed = actions.stream().filter(a -> "FAILED".equals(a.status())).count();
            long unclassified = actions.stream().filter(a -> "FAILED".equals(a.status())
                    && AgentFailures.FailureClass.UNCLASSIFIED.name().equals(a.failureKind())).count();
            out.get(id).put("problems", problems(failed, unclassified, AgentEvaluation.repeatedFailures(actions)));
        });
        Instant n = now;
        db.sql("SELECT player_id, holder, token, expires_at FROM agent_leases WHERE player_id IN (:ids)").param("ids", ids).query((rs, i) -> {
            Map<String, Object> l = new LinkedHashMap<>();
            l.put("holder", rs.getString(2));
            l.put("token", rs.getLong(3));
            Instant exp = rs.getTimestamp(4).toInstant();
            l.put("expiresAt", exp);
            l.put("active", exp.isAfter(n));
            out.get(rs.getObject(1, UUID.class)).put("lease", l);
            return 1;
        }).list();
        return out;
    }

    static Map<String, Object> problems(long failed, long unclassified, List<Map<String, Object>> repeated) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("failed", failed);
        p.put("unclassified", unclassified);
        p.put("repeated", repeated);
        p.put("attention", repeated.stream().anyMatch(r -> Boolean.TRUE.equals(r.get("attention"))));
        p.put("count", failed + repeated.size());
        return p;
    }

    /** 화면용 결과: DONE 이라도 서버 원장 증거와 월드 증거가 모두 있어야 SUCCEEDED, 아니면 DONE_UNVERIFIED */
    static String outcome(String status, String evidence) {
        if (!"DONE".equals(status)) return status;
        return "both".equals(evidence) ? "SUCCEEDED" : "DONE_UNVERIFIED";
    }

    // ---------- 상세 ----------

    @SuppressWarnings("unchecked")
    public Map<String, Object> detail(UUID playerId) {
        requireAgent(playerId);
        Instant now = clock.instant();
        Map<String, Object> summary = summaries(List.of(playerId), now).get(playerId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("playerId", playerId);
        out.put("nickname", db.sql("SELECT nickname FROM players WHERE id=?").param(playerId).query(String.class).optional().orElse(null));
        out.putAll(summary);
        Map<String, Object> current = (Map<String, Object>) summary.get("currentAction");
        Map<String, Object> why = null;
        if (current != null) {
            why = db.sql("""
                    SELECT d.id, d.picked, d.policy_source, d.decided_by, d.reason_code, d.reason_summary, d.scored::text,
                           d.constraints_checked::text, d.expected_cost, d.expected_duration_s, d.difficulty, d.created_at, d.goal_key,
                           d.world_state_version
                    FROM agent_action_runs a JOIN agent_decisions d ON d.id = a.decision_id OR d.action_key = a.action_key
                    WHERE a.action_key=? ORDER BY d.id DESC LIMIT 1
                    """).param(current.get("actionKey")).query((rs, i) -> decisionRow(rs.getLong(1), rs.getString(2),
                    rs.getString(3) == null ? rs.getString(4) : rs.getString(3), rs.getString(5), rs.getString(6), rs.getString(7),
                    rs.getString(8), (Integer) rs.getObject(9), (Integer) rs.getObject(10), rs.getString(11), rs.getTimestamp(12).toInstant(),
                    rs.getString(13), (Long) rs.getObject(14))).optional().orElse(null);
        }
        out.put("why", why);
        Map<String, Object> next = next(playerId, summary);
        out.put("next", next);
        out.put("recentFailures", db.sql("""
                SELECT action_key, activity, failure_code, failure_class, recovery, finished_at FROM agent_action_runs
                WHERE player_id=? AND status='FAILED' ORDER BY selected_at DESC, id DESC LIMIT 5
                """).param(playerId).query((rs, i) -> {
            Map<String, Object> f = new LinkedHashMap<>();
            f.put("actionKey", rs.getObject(1, UUID.class));
            f.put("activity", rs.getString(2));
            f.put("failureCode", rs.getString(3));
            f.put("failureClass", rs.getString(4) == null ? AgentFailures.classify(rs.getString(3)).name() : rs.getString(4));
            f.put("recovery", rs.getString(5));
            Timestamp at = rs.getTimestamp(6);
            f.put("at", at == null ? null : at.toInstant());
            return f;
        }).list());
        out.put("aiMode", gate.status().get("mode"));
        out.put("story", story(current, why, next));
        return out;
    }

    /** 다음 행동: 실행기 줄(agenda) 첫 번째 → 남은 계획 → 현재 목표 순서로 */
    @SuppressWarnings("unchecked")
    Map<String, Object> next(UUID playerId, Map<String, Object> summary) {
        Map<String, Object> state = db.sql("SELECT state::text FROM agent_runtime_state WHERE player_id=?").param(playerId).query(String.class)
                .optional().map(t -> (Map<String, Object>) json.readValue(t, Map.class)).orElse(Map.of());
        if (state.get("agenda") instanceof List<?> agenda && !agenda.isEmpty() && agenda.get(0) instanceof Map<?, ?> t) {
            return Map.of("source", "agenda", "activity", String.valueOf(t.get("kind")), "priority", String.valueOf(t.get("priority")));
        }
        if (state.get("plan") instanceof List<?> plan && !plan.isEmpty() && plan.get(0) instanceof Map<?, ?> t) {
            return Map.of("source", "plan", "activity", String.valueOf(t.get("pick")));
        }
        if (summary.get("currentGoal") instanceof Map<?, ?> g) {
            return Map.of("source", "goal", "activity", String.valueOf(g.get("title")));
        }
        return null;
    }

    /** 한 줄 설명: 현재 하는 일 → 이유 → 다음 행동 */
    static String story(Map<String, Object> current, Map<String, Object> why, Map<String, Object> next) {
        String now = current == null ? "쉬는 중" : current.get("activity") + "(" + current.get("outcome") + ")";
        String reason = why == null ? "기록된 판단 없음"
                : why.get("reasonSummary") != null ? String.valueOf(why.get("reasonSummary")) : String.valueOf(why.get("reasonCode"));
        String then = next == null ? "미정" : String.valueOf(next.get("activity"));
        return now + " → " + reason + " → " + then;
    }

    Map<String, Object> decisionRow(long id, String picked, String policy, String reasonCode, String reasonSummary, String scored,
            String constraints, Integer cost, Integer duration, String difficulty, Instant at, String goalKey, Long worldVersion) {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("decisionId", id);
        d.put("selectedAction", picked);
        d.put("policySource", policy);
        d.put("reasonCode", reasonCode);
        d.put("reasonSummary", reasonSummary);
        d.put("candidates", scored == null ? null : json.readTree(scored));
        d.put("constraintsChecked", constraints == null ? null : json.readTree(constraints));
        d.put("expectedCost", cost);
        d.put("expectedDurationSec", duration);
        d.put("difficulty", difficulty);
        d.put("decidedAt", at);
        d.put("activeGoalId", goalKey);
        d.put("worldStateVersion", worldVersion);
        return d;
    }

    // ---------- 행동 기록 ----------

    public Map<String, Object> actions(UUID playerId, int page, int size, String status) {
        requireAgent(playerId);
        if (status != null && !status.isBlank() && !ACTION_STATUSES.contains(status))
            throw new ApiProblem(400, "INVALID_STATUS", "status 는 " + ACTION_STATUSES + " 중 하나입니다.");
        String st = status == null || status.isBlank() ? null : status;
        int p = page(page), n = size(size);
        long total = db.sql("SELECT count(*) FROM agent_action_runs WHERE player_id=? AND (CAST(? AS VARCHAR) IS NULL OR status=?)")
                .params(playerId, st, st).query(Long.class).single();
        List<Map<String, Object>> items = db.sql("""
                SELECT action_key, activity, source, status, attempts, failure_code, failure_class, failure_version, recovery, dedupe_key,
                       detail, coins, replays, selected_at, started_at, finished_at, correlation_id, decision_id, world_state_version,
                       server_proof::text, world_proof::text, evidence_level, recovered_from
                FROM agent_action_runs WHERE player_id=? AND (CAST(? AS VARCHAR) IS NULL OR status=?)
                ORDER BY selected_at DESC, id DESC LIMIT ? OFFSET ?
                """).params(playerId, st, st, n, (long) p * n).query((rs, i) -> {
            Map<String, Object> a = new LinkedHashMap<>();
            a.put("actionKey", rs.getObject(1, UUID.class));
            a.put("activity", rs.getString(2));
            a.put("source", rs.getString(3));
            a.put("status", rs.getString(4));
            a.put("outcome", outcome(rs.getString(4), rs.getString(22)));
            a.put("attempts", rs.getInt(5));
            a.put("failureCode", rs.getString(6));
            String cls = rs.getString(7);
            a.put("failureClass", cls == null && "FAILED".equals(rs.getString(4)) ? AgentFailures.classify(rs.getString(6)).name() : cls);
            a.put("failureVersion", rs.getString(8));
            a.put("recovery", rs.getString(9));
            a.put("dedupeKey", rs.getString(10));
            a.put("detail", rs.getString(11));
            a.put("coins", rs.getObject(12));
            a.put("replays", rs.getInt(13));
            Instant sel = rs.getTimestamp(14).toInstant();
            Timestamp started = rs.getTimestamp(15), finished = rs.getTimestamp(16);
            Map<String, Object> times = new LinkedHashMap<>();
            times.put("selectedAt", sel);
            times.put("startedAt", started == null ? null : started.toInstant());
            times.put("finishedAt", finished == null ? null : finished.toInstant());
            times.put("startLagSec", started == null ? null : Duration.between(sel, started.toInstant()).toSeconds());
            times.put("durationSec", finished == null ? null : Duration.between(sel, finished.toInstant()).toSeconds());
            a.put("lifecycle", times);
            a.put("correlationId", rs.getObject(17, UUID.class));
            a.put("decisionId", rs.getObject(18));
            a.put("worldStateVersion", rs.getObject(19));
            Map<String, Object> evidence = new LinkedHashMap<>();
            evidence.put("level", rs.getString(22));
            evidence.put("serverProof", rs.getString(20) == null ? null : json.readTree(rs.getString(20)));
            evidence.put("worldProof", rs.getString(21) == null ? null : json.readTree(rs.getString(21)));
            a.put("evidence", evidence);
            a.put("recoveredFrom", rs.getObject(23, UUID.class));
            return a;
        }).list();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("page", p);
        out.put("size", n);
        out.put("total", total);
        out.put("items", items);
        return out;
    }

    // ---------- 판단 기록 ----------

    public Map<String, Object> decisions(UUID playerId, int page, int size) {
        requireAgent(playerId);
        int p = page(page), n = size(size);
        long total = db.sql("SELECT count(*) FROM agent_decisions WHERE player_id=?").param(playerId).query(Long.class).single();
        List<Map<String, Object>> items = db.sql("""
                SELECT id, picked, policy_source, decided_by, reason_code, reason_summary, scored::text, constraints_checked::text,
                       expected_cost, expected_duration_s, difficulty, created_at, goal_key, world_state_version, action_key, result
                FROM agent_decisions WHERE player_id=? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?
                """).params(playerId, n, (long) p * n).query((rs, i) -> {
            Map<String, Object> d = decisionRow(rs.getLong(1), rs.getString(2), rs.getString(3) == null ? rs.getString(4) : rs.getString(3),
                    rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8),
                    (Integer) rs.getObject(9), (Integer) rs.getObject(10), rs.getString(11), rs.getTimestamp(12).toInstant(), rs.getString(13),
                    (Long) rs.getObject(14));
            d.put("resultingActionKey", rs.getObject(15, UUID.class));
            d.put("result", rs.getString(16));
            return d;
        }).list();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("page", p);
        out.put("size", n);
        out.put("total", total);
        out.put("items", items);
        return out;
    }

    // ---------- 주의 목록 ----------

    /** 같은 원인 5번 이상 연속 실패한 에이전트. 일반 생활은 계속하고 관리자에게만 알린다 */
    public Map<String, Object> attention() {
        Instant now = clock.instant();
        List<Map<String, Object>> agents = accounts.players();
        Map<UUID, Map<String, Object>> rows = summaries(agents.stream().map(a -> (UUID) a.get("playerId")).toList(), now);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> a : agents) {
            Map<String, Object> r = rows.get((UUID) a.get("playerId"));
            Map<?, ?> problems = (Map<?, ?>) r.get("problems");
            if (!Boolean.TRUE.equals(problems.get("attention"))) continue;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("playerId", a.get("playerId"));
            item.put("nickname", a.get("nickname"));
            item.put("repeated", problems.get("repeated"));
            item.put("lastSeenAt", r.get("lastSeenAt"));
            items.add(item);
        }
        items.sort(Comparator.comparing(x -> String.valueOf(x.get("nickname"))));
        return Map.of("generatedAt", now, "failureVersion", AgentFailures.VERSION, "items", items);
    }

    private void requireAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
    }
}
