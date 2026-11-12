package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * AI 시민 판단 · 행동 타임라인 (7단계, docs/agents/ai-citizen-decision-timeline.md). 관리자 읽기 전용.
 *
 * <ul>
 *   <li>대상: 지정 playerId 의 AI 시민 판단(agent_decisions.evidence.shadow 가 있는 것)만. 다른 계정 기록은 섞지 않는다.</li>
 *   <li>판단 ↔ 행동 연결은 ID 로만: agent_action_runs.decision_id = 판단 id, 또는 agent_decisions.action_key = 행동 키.
 *       규칙 실행 판단(SHADOW · 폴백)은 실행기가 같은 correlationId 를 실제 규칙 행동에 붙이므로(life.mjs) 그 id 로도 잇는다 —
 *       단 그 행동이 다른 AI 시민 판단에 decision_id 로 묶여 있으면 잇지 않는다. 시간이 가깝다는 이유로 잇지 않는다.
 *       한 판단에 행동이 둘 이상이면 AMBIGUOUS.</li>
 *   <li>구매 결제는 멱등 키 ai-home-{판단 id} 의 PROPERTY_BUY 업무와 그 업무의 코인 원장 줄로 확인한다.</li>
 *   <li>행동 시간(시작 ~ 끝) 안의 서버 코인 원장은 사유별로 나눠 보여 준다 (도감 보상과 판매 대금을 섞지 않음, 다른 원인도 들어올 수 있음을 표시).</li>
 *   <li>재계획: 새 판단의 replan.fromDecisionId 로 앞 판단과 잇는다 (replacedBy). 현재 값으로 과거 칸을 채우지 않는다.</li>
 *   <li>쿼리 수는 쪽 크기와 무관 (판단 · 행동 · 설명 · 구매 · 원장 · 다음 판단 · 현재 상태 몇 개).</li>
 * </ul>
 */
@Service
public class AgentAiTimeline {

    static final Set<String> ORDERS = Set.of("asc", "desc");
    static final Set<String> POLICIES = Set.of("all", "AI", "RULE");
    static final Set<String> OUTCOMES = Set.of("all", "success", "failure", "skipped", "replan", "none");
    static final String SHADOW = "d.evidence->'shadow' IS NOT NULL";

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final AgentAiCitizenActive active;
    private final JsonMapper json;

    public AgentAiTimeline(JdbcClient db, AgentAccounts accounts, AgentAiCitizenActive active, JsonMapper json) {
        this.db = db;
        this.accounts = accounts;
        this.active = active;
        this.json = json;
    }

    public record Query(int page, int size, String order, String policy, String outcome, UUID correlationId, Instant from, Instant to) {
    }

    public Map<String, Object> timeline(UUID playerId, Query q) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        String order = q.order() == null || q.order().isBlank() ? "asc" : q.order();
        String policy = q.policy() == null || q.policy().isBlank() ? "all" : q.policy();
        String outcome = q.outcome() == null || q.outcome().isBlank() ? "all" : q.outcome();
        if (!ORDERS.contains(order)) throw new ApiProblem(400, "INVALID_ORDER", "order 는 asc · desc 입니다.");
        if (!POLICIES.contains(policy)) throw new ApiProblem(400, "INVALID_POLICY", "policy 는 " + POLICIES + " 중 하나입니다.");
        if (!OUTCOMES.contains(outcome)) throw new ApiProblem(400, "INVALID_OUTCOME", "outcome 은 " + OUTCOMES + " 중 하나입니다.");
        int page = AgentObservability.page(q.page()), size = Math.max(1, Math.min(50, q.size()));

        // 필터 (모두 이 계정 · AI 시민 판단 안에서)
        StringBuilder where = new StringBuilder("d.player_id = :p AND " + SHADOW);
        Map<String, Object> params = new HashMap<>();
        params.put("p", playerId);
        if (!"all".equals(policy)) {
            where.append(" AND d.evidence->'shadow'->>'executedPolicy' = :policy");
            params.put("policy", policy);
        }
        switch (outcome) {
            case "replan" -> where.append(" AND d.evidence->'shadow'->'replan' IS NOT NULL");
            case "none" -> where.append(" AND x.outcome IS NULL");
            case "all" -> { }
            default -> {
                where.append(" AND x.outcome = :outcome");
                params.put("outcome", outcome);
            }
        }
        if (q.correlationId() != null) {
            where.append(" AND d.evidence->'shadow'->>'correlationId' = :corr");
            params.put("corr", q.correlationId().toString());
        }
        if (q.from() != null) {
            where.append(" AND d.created_at >= :from");
            params.put("from", Timestamp.from(q.from()));
        }
        if (q.to() != null) {
            where.append(" AND d.created_at < :to");
            params.put("to", Timestamp.from(q.to()));
        }
        String from = " FROM agent_decisions d LEFT JOIN agent_decision_explanations x ON x.decision_id = d.id AND x.player_id = d.player_id WHERE ";
        long total = db.sql("SELECT count(*)" + from + where).params(params).query(Long.class).single();
        String dir = "asc".equals(order) ? "ASC" : "DESC";
        params.put("lim", size);
        params.put("off", (long) page * size);
        List<Map<String, Object>> items = db.sql("""
                SELECT d.id, d.created_at, d.finished_at, d.picked, d.reason_summary, d.goal_key, d.world_state_version, d.action_key,
                       d.result, d.evidence->'shadow' AS shadow, x.outcome, x.failure_code
                """ + from + where + " ORDER BY d.created_at " + dir + ", d.id " + dir + " LIMIT :lim OFFSET :off")
                .params(params).query((rs, i) -> card(rs.getLong(1), rs.getTimestamp(2).toInstant(),
                        rs.getTimestamp(3) == null ? null : rs.getTimestamp(3).toInstant(), rs.getString(4), rs.getString(5), rs.getString(6),
                        (Long) rs.getObject(7), rs.getObject(8, UUID.class), rs.getString(9), rs.getString(10), rs.getString(11), rs.getString(12)))
                .list();
        attachActions(playerId, items);
        attachPurchases(playerId, items);
        attachReplacedBy(playerId, items);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("playerId", playerId);
        out.put("nickname", db.sql("SELECT nickname FROM players WHERE id=?").param(playerId).query(String.class).optional().orElse(null));
        out.put("dataSource", "SERVER_RECORDS");
        out.put("mode", mode(playerId));
        out.put("current", current(playerId));
        out.put("page", page);
        out.put("size", size);
        out.put("total", total);
        out.put("order", order);
        out.put("items", items);
        return out;
    }

    // ---------- 카드 ----------

    @SuppressWarnings("unchecked")
    Map<String, Object> card(long id, Instant at, Instant finishedAt, String picked, String reasonSummary, String goalKey, Long worldVersion,
            UUID actionKey, String result, String shadowJson, String outcome, String failureCode) {
        Map<String, Object> s = shadowJson == null ? Map.of() : (Map<String, Object>) json.readValue(shadowJson, Map.class);
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("decisionId", id);
        c.put("at", at);
        c.put("finishedAt", finishedAt);
        c.put("correlationId", s.get("correlationId"));
        c.put("goalKey", goalKey);
        String policy = "AI".equals(s.get("executedPolicy")) ? "AI" : "RULE";
        c.put("executedPolicy", policy);
        // AI 정책 판단 = ACTIVE 실행 판단. RULE 정책: AI 추천이 실패 · 거절이면 FALLBACK, 아니면 SHADOW (어느 쪽이든 AI 추천은 실행하지 않음)
        boolean fellBack = s.get("fallback") instanceof Map<?, ?> fb && Boolean.TRUE.equals(fb.get("used"));
        c.put("mode", "AI".equals(policy) ? "ACTIVE" : fellBack ? "FALLBACK" : "SHADOW");
        c.put("picked", picked);
        c.put("reasonSummary", reasonSummary);
        Map<String, Object> versions = new LinkedHashMap<>();
        versions.put("worldStateVersion", worldVersion != null ? worldVersion : s.get("worldStateVersion"));
        versions.put("ledgerVersion", s.get("ledgerVersion"));
        versions.put("model", s.get("model"));
        versions.put("promptVersion", s.get("promptVersion"));
        versions.put("inputSchema", s.get("inputSchema"));
        versions.put("outputSchema", s.get("outputSchema"));
        versions.put("recordVersion", s.get("v"));
        c.put("versions", versions);
        Map<String, Object> atDecision = new LinkedHashMap<>();
        atDecision.put("coins", s.get("coins"));
        atDecision.put("shortfall", s.get("shortfall"));
        atDecision.put("home", s.get("home"));   // 6단계 이전 기록에는 없음 → null ("기록 없음")
        c.put("atDecision", atDecision);
        c.put("candidates", s.getOrDefault("candidates", List.of()));
        c.put("excluded", s.getOrDefault("excluded", List.of()));
        c.put("rule", s.get("rule"));
        c.put("ai", s.get("ai"));
        c.put("fallback", s.get("fallback"));
        c.put("replan", s.get("replan"));
        c.put("targetSwitch", s.get("targetSwitch"));
        // 로컬 Qwen 연결: 판단 때 모델 연결 상태 (설정 모드와 별개) · 복구 뒤 첫 판단 · 끊긴 시간 · 건너뛴 판단 (옛 기록은 null)
        c.put("modelLink", s.get("link"));
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("outcome", outcome);
        r.put("failureCode", failureCode);
        r.put("text", result);
        r.put("facts", s.get("outcome"));        // 실행기가 서버 precheck · 스냅샷 · 원장에서 읽은 값 (7단계부터)
        c.put("result", r);
        c.put("actionKey", actionKey);
        c.put("actions", new ArrayList<>());
        c.put("link", "NONE");
        c.put("linkBy", null);
        c.put("purchase", null);
        c.put("replacedBy", null);
        return c;
    }

    // ---------- 행동 (ID 로만 연결) ----------

    @SuppressWarnings("unchecked")
    void attachActions(UUID playerId, List<Map<String, Object>> items) {
        if (items.isEmpty()) return;
        List<Long> ids = items.stream().map(c -> (Long) c.get("decisionId")).toList();
        List<UUID> keys = items.stream().map(c -> (UUID) c.get("actionKey")).filter(k -> k != null).toList();
        // 규칙 실행 판단(SHADOW · 폴백)의 correlationId — 실행기가 실제 규칙 행동에 같은 id 를 붙인다
        List<UUID> corrs = items.stream().filter(c -> "RULE".equals(c.get("executedPolicy"))).map(c -> uuidOrNull(c.get("correlationId")))
                .filter(k -> k != null).toList();
        Map<String, Object> params = new HashMap<>();
        params.put("p", playerId);
        params.put("ids", ids);
        params.put("keys", keys.isEmpty() ? List.of(new UUID(0, 0)) : keys);
        params.put("corrs", corrs.isEmpty() ? List.of(new UUID(0, 0)) : corrs);
        List<Map<String, Object>> runs = db.sql("""
                SELECT action_key, activity, source, status, attempts, failure_code, failure_class, recovery, detail, coins, replays,
                       selected_at, started_at, finished_at, correlation_id, decision_id, evidence_level, recovered_from
                FROM agent_action_runs WHERE player_id = :p AND (decision_id IN (:ids) OR action_key IN (:keys) OR correlation_id IN (:corrs))
                ORDER BY selected_at, id
                """).params(params).query((rs, i) -> {
            Map<String, Object> a = new LinkedHashMap<>();
            a.put("actionKey", rs.getObject(1, UUID.class));
            a.put("activity", rs.getString(2));
            a.put("source", rs.getString(3));
            a.put("status", rs.getString(4));
            a.put("outcome", AgentObservability.outcome(rs.getString(4), rs.getString(17)));
            a.put("attempts", rs.getInt(5));
            a.put("failureCode", rs.getString(6));
            a.put("failureClass", rs.getString(7));
            a.put("recovery", rs.getString(8));
            a.put("detail", rs.getString(9));
            a.put("coins", rs.getObject(10));
            a.put("replays", rs.getInt(11));
            a.put("selectedAt", rs.getTimestamp(12).toInstant());
            a.put("startedAt", rs.getTimestamp(13) == null ? null : rs.getTimestamp(13).toInstant());
            a.put("finishedAt", rs.getTimestamp(14) == null ? null : rs.getTimestamp(14).toInstant());
            a.put("correlationId", rs.getObject(15, UUID.class));
            a.put("decisionId", rs.getObject(16));
            a.put("evidenceLevel", rs.getString(17));
            a.put("recoveredFrom", rs.getObject(18, UUID.class));
            a.put("ledger", new LinkedHashMap<String, Long>());
            return a;
        }).list();
        // 행동이 가리키는 판단이 AI 시민 판단인가 (그렇다면 correlationId 로 다른 판단에 붙이지 않는다)
        List<Long> runDecisions = runs.stream().map(a -> a.get("decisionId")).filter(v -> v instanceof Number).map(v -> ((Number) v).longValue()).distinct().toList();
        Set<Long> aiCitizenDecisions = runDecisions.isEmpty() ? Set.of() : Set.copyOf(db.sql(
                "SELECT d.id FROM agent_decisions d WHERE d.player_id = :p AND d.id IN (:ids) AND " + SHADOW)
                .param("p", playerId).param("ids", runDecisions).query(Long.class).list());
        for (Map<String, Object> c : items) {
            long id = (Long) c.get("decisionId");
            UUID key = (UUID) c.get("actionKey");
            UUID corr = "RULE".equals(c.get("executedPolicy")) ? uuidOrNull(c.get("correlationId")) : null;
            List<Map<String, Object>> mine = new ArrayList<>();
            boolean viaCorrelation = false;
            for (Map<String, Object> a : runs) {
                boolean byId = a.get("decisionId") instanceof Number n && n.longValue() == id;
                boolean byKey = key != null && key.equals(a.get("actionKey"));
                // 규칙 실행 판단 ↔ 같은 묶음의 규칙 행동만 (AI 실행 행동 · 다른 AI 시민 판단에 묶인 행동은 제외)
                boolean byCorr = corr != null && corr.equals(a.get("correlationId")) && !"ai".equals(a.get("source"))
                        && !(a.get("decisionId") instanceof Number n2 && aiCitizenDecisions.contains(n2.longValue()));
                if (byId || byKey || byCorr) {
                    mine.add(a);
                    if (!byId && !byKey) viaCorrelation = true;
                }
            }
            ((List<Map<String, Object>>) c.get("actions")).addAll(mine);
            c.put("link", mine.isEmpty() ? "NONE" : mine.size() == 1 ? "LINKED" : "AMBIGUOUS");
            c.put("linkBy", mine.isEmpty() ? null : viaCorrelation ? "CORRELATION" : "DECISION");
        }
        attachLedger(playerId, runs);
    }

    /** 행동 시간(선택 ~ 끝) 안의 서버 코인 원장 사유별 합. 끝나지 않은 행동은 비움 (구매처럼 시작 기록보다 결제가 먼저 남는 경우도 들어가게 선택 시각부터) */
    @SuppressWarnings("unchecked")
    void attachLedger(UUID playerId, List<Map<String, Object>> runs) {
        List<Map<String, Object>> done = runs.stream().filter(a -> a.get("finishedAt") != null).toList();
        if (done.isEmpty()) return;
        Instant min = done.stream().map(a -> (Instant) a.get("selectedAt")).min(Instant::compareTo).get();
        Instant max = done.stream().map(a -> (Instant) a.get("finishedAt")).max(Instant::compareTo).get();
        record Tx(Instant at, String reason, long amount) {
        }
        List<Tx> txs = db.sql("""
                SELECT created_at, reason_type, amount FROM coin_transactions
                WHERE player_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at LIMIT 2000
                """).params(playerId, Timestamp.from(min), Timestamp.from(max))
                .query((rs, i) -> new Tx(rs.getTimestamp(1).toInstant(), rs.getString(2), rs.getLong(3))).list();
        for (Map<String, Object> a : done) {
            Instant s = (Instant) a.get("selectedAt");
            Instant e = (Instant) a.get("finishedAt");
            Map<String, Long> ledger = (Map<String, Long>) a.get("ledger");
            for (Tx t : txs) if (!t.at().isBefore(s) && !t.at().isAfter(e)) ledger.merge(t.reason(), t.amount(), Long::sum);
        }
    }

    // ---------- 구매 (멱등 키로) ----------

    /** AI 실행(ACTIVE) 구매 판단만. SHADOW · 폴백의 AI 구매 추천은 실행하지 않았으므로 결제 기록을 찾지도 붙이지도 않는다 */
    static boolean executedBuy(Map<String, Object> c) {
        return "AI".equals(c.get("executedPolicy")) && "BUY_PROPERTY".equals(aiAction(c));
    }

    void attachPurchases(UUID playerId, List<Map<String, Object>> items) {
        List<String> keys = items.stream().filter(AgentAiTimeline::executedBuy).map(c -> "ai-home-" + c.get("decisionId")).toList();
        if (keys.isEmpty()) return;
        Map<String, Map<String, Object>> byKey = new HashMap<>();
        db.sql("""
                SELECT b.idempotency_key, b.status, b.response_status, b.completed_at,
                       (SELECT sum(t.amount) FROM coin_transactions t WHERE t.business_operation_id = b.id) AS paid
                FROM business_operations b
                WHERE b.actor_player_id = :p AND b.operation_type = 'PROPERTY_BUY' AND b.idempotency_key IN (:keys)
                """).param("p", playerId).param("keys", keys).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("idempotencyKey", rs.getString(1));
            m.put("status", rs.getString(2));
            m.put("responseStatus", rs.getObject(3));
            m.put("completedAt", rs.getTimestamp(4) == null ? null : rs.getTimestamp(4).toInstant());
            Object paid = rs.getObject(5);
            m.put("ledgerAmount", paid == null ? null : ((Number) paid).longValue());
            byKey.put(rs.getString(1), m);
            return 1;
        }).list();
        for (Map<String, Object> c : items) {
            if (!executedBuy(c)) continue;
            Map<String, Object> m = byKey.get("ai-home-" + c.get("decisionId"));
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("recorded", m != null);   // 업무 기록이 없으면 결제 시도가 서버에 남지 않은 것 (409 거절 · 미실행)
            if (m != null) p.putAll(m);
            c.put("purchase", p);
        }
    }

    static UUID uuidOrNull(Object v) {
        try {
            return v == null ? null : UUID.fromString(String.valueOf(v));
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    @SuppressWarnings("unchecked")
    static String aiAction(Map<String, Object> c) {
        return c.get("ai") instanceof Map<?, ?> ai ? (String) ((Map<String, Object>) ai).get("action") : null;
    }

    // ---------- 재계획 (다음 판단의 fromDecisionId) ----------

    void attachReplacedBy(UUID playerId, List<Map<String, Object>> items) {
        if (items.isEmpty()) return;
        List<String> ids = items.stream().map(c -> String.valueOf(c.get("decisionId"))).toList();
        Map<String, Long> next = new HashMap<>();
        db.sql("""
                SELECT d.evidence->'shadow'->'replan'->>'fromDecisionId', min(d.id) FROM agent_decisions d
                WHERE d.player_id = :p AND d.evidence->'shadow'->'replan'->>'fromDecisionId' IN (:ids) GROUP BY 1
                """).param("p", playerId).param("ids", ids).query((rs, i) -> next.put(rs.getString(1), rs.getLong(2))).list();
        for (Map<String, Object> c : items) c.put("replacedBy", next.get(String.valueOf(c.get("decisionId"))));
    }

    // ---------- 지금 상태 · 모드 ----------

    /**
     * 최신 관측 상태 (과거 판단 칸과 따로). 읽기만 한다 — 목표 원장 · 게임 상태를 바꾸지 않는다.
     * 사는 집 수는 기존 서버 판정({@link AgentAiCitizenActive#residentialHomes}: HOME · APARTMENT · OFFICETEL, 텃밭 · 차고 아님)을 그대로 쓰고,
     * 읽기에 실패하면 0 이 아니라 null ("확인 불가").
     */
    Map<String, Object> current(UUID playerId) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("observedAt", Instant.now());
        out.put("coins", db.sql("SELECT coin_balance FROM players WHERE id=?").param(playerId).query(Long.class).optional().orElse(null));
        Long homes = residentialHomesOrNull(playerId);
        out.put("residentialHomes", homes);
        Map<String, Object> goal = db.sql("""
                SELECT goal_key, title, status, progress, updated_at, done_when->>'homesAtLeast' FROM agent_goals
                WHERE player_id=? AND goal_key='long.home' ORDER BY updated_at DESC LIMIT 1
                """).param(playerId).query((rs, i) -> {
            Map<String, Object> g = new LinkedHashMap<>();
            g.put("key", rs.getString(1));
            g.put("title", rs.getString(2));
            g.put("status", rs.getString(3));
            g.put("progress", rs.getDouble(4));
            g.put("updatedAt", rs.getTimestamp(5).toInstant());
            g.put("homesAtLeast", parseLongOr(rs.getString(6), 1));
            return g;
        }).optional().orElse(null);
        out.put("goal", goal);
        // 저장된 목표 상태 ↔ 지금 서버 소유 사실 (저장된 상태는 실행기가 목표를 다시 읽을 때 바뀐다. 여기서 바꾸지 않는다)
        out.put("goalFact", goalFact(goal == null ? null : (String) goal.get("status"), goal == null ? 1 : (Long) goal.get("homesAtLeast"), homes));
        // 목표 집: 서버 ACTIVE 설정의 목표, 없으면 가장 최근 판단에 남은 목표 집 id → 지금 매물 값
        Map<String, Object> st = active.statusFor(playerId);
        String target = (String) st.get("targetPropertyId");
        if (target == null) {
            target = db.sql("SELECT d.evidence->'shadow'->'home'->'target'->>'propertyId' FROM agent_decisions d WHERE d.player_id=? AND "
                    + SHADOW + " AND d.evidence->'shadow'->'home'->'target' IS NOT NULL ORDER BY d.created_at DESC, d.id DESC LIMIT 1")
                    .param(playerId).query(String.class).optional().orElse(null);
        }
        out.put("target", target == null ? null : property(playerId, target));
        Long coins = (Long) out.get("coins");
        Map<?, ?> t = (Map<?, ?>) out.get("target");
        // 이미 사는 집이 있거나 소유를 확인할 수 없으면 부족액은 내지 않는다 (null)
        boolean noShortfall = homes == null || homes > 0;
        out.put("shortfall", noShortfall || coins == null || t == null || t.get("price") == null ? null
                : Math.max(((Number) t.get("price")).longValue() - coins, 0));
        List<Map<String, Object>> alts = new ArrayList<>();
        for (Object id : (List<?>) st.get("alternativePropertyIds")) {
            Map<String, Object> p = property(playerId, String.valueOf(id));
            if (p != null) alts.add(p);
        }
        out.put("alternatives", alts);
        out.put("lastDecisionAt", db.sql("SELECT max(d.created_at) FROM agent_decisions d WHERE d.player_id=? AND " + SHADOW)
                .param(playerId).query(Timestamp.class).optional().map(Timestamp::toInstant).orElse(null));
        return out;
    }

    /** 사는 집 수 (기존 판정). 읽기 실패면 null — "집 0채" 로 바꾸지 않는다 */
    Long residentialHomesOrNull(UUID playerId) {
        try {
            return active.residentialHomes(playerId);
        } catch (RuntimeException e) {
            return null;
        }
    }

    static long parseLongOr(String s, long fallback) {
        try {
            return s == null ? fallback : Long.parseLong(s.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    /**
     * 저장된 목표 상태와 지금 서버 소유 사실을 나란히 둔다 (어느 쪽도 고치지 않음).
     * code: OWNERSHIP_UNKNOWN · NO_GOAL_RECORD · CONDITION_MET_NO_GOAL_RECORD · DONE_AND_OWNED · DONE_BUT_NOT_OWNED_NOW
     *       · CONDITION_MET_PENDING_UPDATE · IN_PROGRESS · OTHER
     */
    static Map<String, Object> goalFact(String storedStatus, long need, Long homes) {
        long required = Math.max(1, need);
        Boolean met = homes == null ? null : homes >= required;
        String code;
        if (homes == null) code = "OWNERSHIP_UNKNOWN";
        else if (storedStatus == null) code = met ? "CONDITION_MET_NO_GOAL_RECORD" : "NO_GOAL_RECORD";
        else if ("DONE".equals(storedStatus)) code = met ? "DONE_AND_OWNED" : "DONE_BUT_NOT_OWNED_NOW";
        else if (Set.of("ACTIVE", "BLOCKED").contains(storedStatus)) code = met ? "CONDITION_MET_PENDING_UPDATE" : "IN_PROGRESS";
        else code = "OTHER";
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("storedStatus", storedStatus);
        out.put("residentialHomes", homes);
        out.put("requiredHomes", required);
        out.put("conditionMet", met);
        out.put("code", code);
        return out;
    }

    /** 지금 매물 값 + 소유 (MINE · OTHER · NONE) */
    Map<String, Object> property(UUID playerId, String id) {
        UUID pid;
        try {
            pid = UUID.fromString(id);
        } catch (IllegalArgumentException e) {
            return null;
        }
        return db.sql("""
                SELECT p.id, p.name, p.base_price, p.sale_status,
                       (SELECT oa.owner_player_id FROM property_instances pi JOIN owned_assets oa ON oa.id = pi.owned_asset_id
                        WHERE pi.parcel_id = p.id AND pi.released_at IS NULL LIMIT 1)
                FROM property_parcels p WHERE p.id=?
                """).param(pid).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("propertyId", rs.getObject(1, UUID.class).toString());
            m.put("name", rs.getString(2));
            m.put("price", rs.getLong(3));
            m.put("status", rs.getString(4));
            UUID owner = rs.getObject(5, UUID.class);
            m.put("owner", owner == null ? "NONE" : owner.equals(playerId) ? "MINE" : "OTHER");
            return m;
        }).optional().orElse(null);
    }

    /** 모드: 서버 ACTIVE 허가(설정) + 마지막 기록의 정책 + 진행 중 여부 (실행기 env 는 서버가 모름) */
    Map<String, Object> mode(UUID playerId) {
        Map<String, Object> out = new LinkedHashMap<>(active.statusFor(playerId));
        Map<String, Object> last = db.sql("SELECT d.evidence->'shadow'->>'executedPolicy', d.created_at, d.finished_at FROM agent_decisions d WHERE d.player_id=? AND "
                + SHADOW + " ORDER BY d.created_at DESC, d.id DESC LIMIT 1").param(playerId).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("recordMode", "AI".equals(rs.getString(1)) ? "ACTIVE" : "SHADOW");
            m.put("at", rs.getTimestamp(2).toInstant());
            m.put("finished", rs.getTimestamp(3) != null);
            return m;
        }).optional().orElse(null);
        out.put("lastRecord", last);
        String running = db.sql("""
                SELECT activity FROM agent_action_runs WHERE player_id=? AND status IN ('SELECTED','STARTED','RUNNING')
                ORDER BY selected_at DESC, id DESC LIMIT 1
                """).param(playerId).query(String.class).optional().orElse(null);
        out.put("runningActivity", running);
        out.put("state", last == null ? "NO_RECORD" : running != null || !Boolean.TRUE.equals(last.get("finished")) ? "IN_PROGRESS" : "FINISHED");
        return out;
    }
}
