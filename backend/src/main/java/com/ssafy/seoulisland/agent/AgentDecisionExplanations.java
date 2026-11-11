package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * 판단 설명 (2026-11-07): 관리자 화면에서 에이전트가 지금 어떤 행동을 왜 골랐는지 본다.
 *
 * <p>실행기가 판단 때 보낸 구조화된 값만 검사해서 담는다 — 목표 종류 · 성격(종류 · 성향 숫자) · 후보별 점수와 곱한 값 ·
 * 빠진 후보와 이유 코드 · 고른 방법. 서버는 규칙/LLM 여부와 LLM 상태(썼음 · 꺼짐 · 중요하지 않아 규칙 · 답 없음 · 후보 밖)를 붙이고,
 * 끝나면 결과(성공 · 실패 · 건너뜀)를 붙인다. LLM 이 쓴 이유 문장 · 프롬프트 · 사용자 채팅은 여기 넣지 않는다.
 * 채팅 답장에서 LLM 이 꺼져 있어 말하지 않은 경우는 내용 없이 "침묵" 한 줄만 남긴다.
 *
 * <p>보존: 7일, 에이전트마다 최근 300개 (1시간마다 정리). 관리자 조회는 한 번에 최대 50개, id 커서로 다음 장.
 */
@Service
public class AgentDecisionExplanations {

    private static final Logger log = LoggerFactory.getLogger(AgentDecisionExplanations.class);

    static final int KEEP_DAYS = 7;
    static final int KEEP_PER_AGENT = 300;
    static final int PAGE_MAX = 50;
    static final int MAX_SCORES = 8;
    static final Pattern ID = Pattern.compile("[a-z][a-z0-9_:-]{0,39}");
    static final Pattern CODE = Pattern.compile("[A-Z][A-Z0-9_]{0,39}");
    /** 점수에 곱하는 값 이름 (실행기 life.mjs scoreOf 와 같다). 이 밖의 키는 버린다 */
    static final Set<String> FACTORS = Set.of("personality", "like", "bias", "interest", "learned", "participation", "context",
            "repetition", "population", "profile", "goalType", "content", "weight");
    /** 후보가 빠진 이유 코드 */
    static final Map<String, String> EXCLUDE_REASONS = Map.of(
            "loop_blocked", "같은 이유로 3번 연달아 실패해 30분 쉬는 중",
            "economy_limit", "오늘 · 이번 주 벌 만큼 벌어서 돈 버는 일은 쉼",
            "disliked", "싫어하는 활동",
            "unavailable", "지금 할 수 없음",
            "cooldown", "잠깐 쉬는 중");
    static final Set<String> RULES = Set.of("weighted", "must_sell", "goal", "plan", "admin");
    static final Set<String> STATS = Set.of("life", "story", "minigame", "social", "explore");
    static final Set<String> OUTCOMES = Set.of("success", "failure", "skipped");

    private final JdbcClient db;
    private final JsonMapper json;

    public AgentDecisionExplanations(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    // ---------- 저장 ----------

    /**
     * 판단 하나의 설명을 남긴다. 설명 저장이 실패해도 판단은 그대로 간다 (로그만, 내용 없이 코드).
     *
     * @param aiFailed AgentMind 가 evidence 에 남긴 LLM 실패 표시 (offline · low_importance_rule · no_answer · not_a_candidate:…) 또는 null
     */
    public void recordDecision(UUID playerId, long decisionId, List<String> candidateIds, String picked, String by, String aiFailed,
            Map<String, Object> explain, AgentMind.Persona persona) {
        try {
            Map<String, Object> e = explain == null ? Map.of() : explain;
            Map<String, Object> goal = goal(e.get("goal"), persona);
            Map<String, Object> personality = personality(e.get("personality"), persona);
            List<Map<String, Object>> scores = scores(e.get("scores"), candidateIds);
            List<Map<String, Object>> excluded = excluded(e.get("excluded"));
            String rule = e.get("rule") instanceof String r && RULES.contains(r) ? r : null;
            db.sql("""
                    INSERT INTO agent_decision_explanations(decision_id, player_id, kind, picked, rule, engine, llm_status, goal, personality, scores, excluded)
                    VALUES (?, ?, 'activity', ?, ?, ?, ?, CAST(? AS jsonb), CAST(? AS jsonb), CAST(? AS jsonb), CAST(? AS jsonb))
                    ON CONFLICT DO NOTHING
                    """).params(decisionId, playerId, picked, rule, "ai".equals(by) ? "llm" : "rule", llmStatus(by, aiFailed),
                    json.writeValueAsString(goal), json.writeValueAsString(personality), json.writeValueAsString(scores),
                    json.writeValueAsString(excluded)).update();
        } catch (DataAccessException | IllegalArgumentException e) {
            log.warn("event=agent_explanation_record_failed code=EXPLANATION_SAVE_FAILED exception={}", e.getClass().getSimpleName());
        }
    }

    /** 채팅 답장: LLM 이 꺼져 있어 말하지 않음. 받은 말 · 상대 · 답 후보는 담지 않는다 */
    public void recordSilentChat(UUID playerId) {
        try {
            db.sql("INSERT INTO agent_decision_explanations(player_id, kind, engine, llm_status) VALUES (?, 'chat', 'none', 'silent_unavailable')")
                    .param(playerId).update();
        } catch (DataAccessException e) {
            log.warn("event=agent_explanation_record_failed code=EXPLANATION_SAVE_FAILED exception={}", e.getClass().getSimpleName());
        }
    }

    /** 결과 붙이기: success · failure · skipped (모르는 값은 무시), 실패 코드는 대문자 코드만 */
    public void recordOutcome(UUID playerId, long decisionId, String outcome, String failureCode) {
        if (outcome == null || !OUTCOMES.contains(outcome)) return;
        String code = "failure".equals(outcome) && failureCode != null && CODE.matcher(failureCode).matches() ? failureCode : null;
        try {
            db.sql("UPDATE agent_decision_explanations SET outcome=?, failure_code=?, finished_at=now() WHERE decision_id=? AND player_id=?")
                    .params(outcome, code, decisionId, playerId).update();
        } catch (DataAccessException e) {
            log.warn("event=agent_explanation_record_failed code=EXPLANATION_SAVE_FAILED exception={}", e.getClass().getSimpleName());
        }
    }

    static String llmStatus(String by, String aiFailed) {
        if ("ai".equals(by)) return "used";
        if (aiFailed == null) return "rule_only";
        if (aiFailed.equals("offline")) return "unavailable";
        if (aiFailed.equals("low_importance_rule")) return "low_importance";
        if (aiFailed.equals("shadow_mode")) return "shadow";
        if (aiFailed.equals("no_answer")) return "no_answer";
        if (aiFailed.startsWith("not_a_candidate")) return "not_candidate";
        return "rule_only";
    }

    // ---------- 검사 (구조화된 값만) ----------

    static Map<String, Object> goal(Object raw, AgentMind.Persona persona) {
        Map<String, Object> out = new LinkedHashMap<>();
        List<String> types = new ArrayList<>();
        if (raw instanceof Map<?, ?> m && m.get("types") instanceof List<?> list) {
            for (Object o : list) {
                String c = String.valueOf(o);
                if (AgentGoalTypes.CODES.contains(c) && !types.contains(c) && types.size() < 3) types.add(c);
            }
        }
        out.put("types", types);
        Object wish = raw instanceof Map<?, ?> m ? m.get("wish") : null;
        if (wish == null && persona != null) wish = persona.wish();
        if (wish instanceof String w && !w.isBlank()) out.put("wish", clip(w, 40)); // 관리자가 카드에 적은 꿈 문장
        return out;
    }

    static Map<String, Object> personality(Object raw, AgentMind.Persona persona) {
        Map<String, Object> out = new LinkedHashMap<>();
        Map<?, ?> m = raw instanceof Map<?, ?> x ? x : Map.of();
        if (m.get("type") instanceof String t && CODE.matcher(t).matches()) out.put("type", t);
        if (m.get("stats") instanceof Map<?, ?> stats) {
            Map<String, Object> s = new LinkedHashMap<>();
            for (String k : STATS) if (stats.get(k) instanceof Number n) s.put(k, clamp(n.doubleValue(), 0, 100));
            if (!s.isEmpty()) out.put("stats", s);
        }
        Object risk = m.get("risk") != null ? m.get("risk") : persona == null ? null : persona.risk();
        Object saving = m.get("saving") != null ? m.get("saving") : persona == null ? null : persona.saving();
        if (risk instanceof Number n) out.put("risk", clamp(n.doubleValue(), 0, 100));
        if (saving instanceof Number n) out.put("saving", clamp(n.doubleValue(), 0, 100));
        return out;
    }

    /** 후보 점수: 실제 후보 id 만, 곱한 값은 정해진 이름만, 숫자는 0~1000 · 소수 셋째 자리. 설명이 없으면 후보 id 만 */
    static List<Map<String, Object>> scores(Object raw, List<String> candidateIds) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (raw instanceof List<?> list) {
            for (Object o : list) {
                if (out.size() >= MAX_SCORES || !(o instanceof Map<?, ?> m)) continue;
                String id = String.valueOf(m.get("id"));
                if (!ID.matcher(id).matches() || !candidateIds.contains(id) || out.stream().anyMatch(x -> x.get("id").equals(id))) continue;
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("id", id);
                row.put("score", m.get("score") instanceof Number n ? clamp(n.doubleValue(), 0, 1000) : null);
                row.put("share", m.get("share") instanceof Number n ? clamp(n.doubleValue(), 0, 1) : null);
                Map<String, Object> factors = new LinkedHashMap<>();
                if (m.get("factors") instanceof Map<?, ?> f) {
                    for (Map.Entry<?, ?> fe : f.entrySet()) {
                        String k = String.valueOf(fe.getKey());
                        if (FACTORS.contains(k) && fe.getValue() instanceof Number n) factors.put(k, clamp(n.doubleValue(), 0, 1000));
                    }
                }
                row.put("factors", factors);
                out.add(row);
            }
        }
        if (out.isEmpty()) {
            for (String id : candidateIds) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("id", id);
                row.put("score", null);
                row.put("share", null);
                row.put("factors", Map.of());
                out.add(row);
            }
        }
        return out;
    }

    static List<Map<String, Object>> excluded(Object raw) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (!(raw instanceof List<?> list)) return out;
        for (Object o : list) {
            if (out.size() >= 10 || !(o instanceof Map<?, ?> m)) continue;
            String id = String.valueOf(m.get("id"));
            String reason = String.valueOf(m.get("reason"));
            if (ID.matcher(id).matches() && EXCLUDE_REASONS.containsKey(reason)) out.add(Map.of("id", id, "reason", reason));
        }
        return out;
    }

    private static double clamp(double v, double lo, double hi) {
        if (Double.isNaN(v)) return lo;
        return Math.round(Math.max(lo, Math.min(hi, v)) * 1000) / 1000.0;
    }

    private static String clip(String s, int max) {
        String t = s.strip();
        return t.length() <= max ? t : t.substring(0, max);
    }

    // ---------- 관리자 조회 ----------

    /** 최근 설명 (최신 먼저). before 는 이전 장 마지막 id. 지금 하는 일 = 결과가 아직 없는 가장 최근 활동 판단 */
    public Map<String, Object> page(UUID playerId, int limit, Long before) {
        int n = Math.max(1, Math.min(PAGE_MAX, limit));
        List<Map<String, Object>> items = db.sql("""
                SELECT id, kind, picked, rule, engine, llm_status, goal::text AS goal, personality::text AS personality,
                       scores::text AS scores, excluded::text AS excluded, outcome, failure_code, created_at, finished_at
                FROM agent_decision_explanations WHERE player_id = :p AND (CAST(:before AS BIGINT) IS NULL OR id < :before)
                ORDER BY id DESC LIMIT :n
                """).param("p", playerId).param("before", before).param("n", n + 1).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rs.getLong("id"));
            m.put("kind", rs.getString("kind"));
            m.put("picked", rs.getString("picked"));
            m.put("rule", rs.getString("rule"));
            m.put("engine", rs.getString("engine"));
            m.put("llmStatus", rs.getString("llm_status"));
            m.put("goal", json.readValue(rs.getString("goal"), Map.class));
            m.put("personality", json.readValue(rs.getString("personality"), Map.class));
            m.put("scores", json.readValue(rs.getString("scores"), List.class));
            m.put("excluded", json.readValue(rs.getString("excluded"), List.class));
            m.put("outcome", rs.getString("outcome"));
            m.put("failureCode", rs.getString("failure_code"));
            m.put("at", iso(rs.getTimestamp("created_at")));
            m.put("finishedAt", iso(rs.getTimestamp("finished_at")));
            return m;
        }).list();
        boolean more = items.size() > n;
        List<Map<String, Object>> shown = more ? items.subList(0, n) : items;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", shown);
        out.put("next", more ? shown.get(shown.size() - 1).get("id") : null);
        out.put("current", shown.stream().filter(x -> "activity".equals(x.get("kind")) && x.get("outcome") == null).findFirst().orElse(null));
        out.put("keepDays", KEEP_DAYS);
        out.put("keepPerAgent", KEEP_PER_AGENT);
        out.put("excludeReasons", EXCLUDE_REASONS);
        return out;
    }

    private static String iso(Timestamp t) {
        return t == null ? null : t.toInstant().toString();
    }

    // ---------- 보존 ----------

    /** 7일이 지난 줄 · 에이전트마다 최근 300개를 넘는 줄을 지운다. 지운 수 */
    @Scheduled(initialDelay = 600_000, fixedDelay = 3_600_000)
    public int prune() {
        try {
            int old = db.sql("DELETE FROM agent_decision_explanations WHERE created_at < now() - make_interval(days => ?)").param(KEEP_DAYS).update();
            int over = db.sql("""
                    DELETE FROM agent_decision_explanations e USING (
                      SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY player_id ORDER BY id DESC) AS rn FROM agent_decision_explanations) r
                      WHERE r.rn > ?
                    ) x WHERE e.id = x.id
                    """).param(KEEP_PER_AGENT).update();
            if (old + over > 0) log.info("event=agent_explanation_pruned old={} over={}", old, over);
            return old + over;
        } catch (DataAccessException e) {
            log.warn("event=agent_explanation_prune_failed code=DB_ERROR exception={}", e.getClass().getSimpleName());
            return 0;
        }
    }

    /** 관리자 조회용: 에이전트가 아니면 404 */
    static void requireFound(boolean agent) {
        if (!agent) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
    }
}
