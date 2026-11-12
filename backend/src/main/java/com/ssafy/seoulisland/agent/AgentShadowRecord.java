package com.ssafy.seoulisland.agent;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * AI 시민 3단계 Shadow Mode 비교 기록 (docs/agents/ai-citizen-shadow-mode.md).
 * 실행기가 {@code POST /api/v1/agent/decide} 의 {@code shadow} 칸으로 보내는 "규칙 선택 vs AI 추천" 을 정해진 키 · 범위만 남겨
 * {@code agent_decisions.evidence.shadow} 에 저장한다 (새 테이블 · 마이그레이션 없음).
 *
 * <ul>
 *   <li>숨은 추론 · 프롬프트 · 원문 키({@link AgentWorldState#FORBIDDEN_KEYS})가 어디에든 있으면 400 — 저장하지 않는다.</li>
 *   <li>실행 정책은 RULE 또는 AI(4단계 ACTIVE) 이고, 판단을 남기는 순간에는 언제나 aiExecuted=false (실행 결과는 행동 기록 · 판단 결과로).</li>
 *   <li>AI 정책은 검증을 통과한(valid) 추천만 받는다. 실행 허가(계정 · 활동 · 횟수 · 환경)는 {@link AgentAiCitizenActive} 가 따로 본다.</li>
 *   <li>모르는 키는 버린다. 글은 길이를 자르고 메일 · 전화 · URL 모양은 가린다.</li>
 * </ul>
 */
final class AgentShadowRecord {

    static final String VERSION = "ai-citizen-shadow-v1";
    static final Pattern ACTION = Pattern.compile("[A-Z][A-Z0-9_]{0,39}");
    static final Pattern CODE = Pattern.compile("[A-Z][A-Z0-9_]{0,39}");
    static final Pattern SAFE_ID = Pattern.compile("[A-Za-z0-9:_.-]{1,80}");
    static final Set<String> ARG_KEYS = Set.of("activity", "placeId", "propertyId", "status");
    static final Set<String> SOURCES = Set.of("rule", "ai", "admin", "goal");

    private AgentShadowRecord() {
    }

    /** null 이면 null (Shadow 아님). 형식이 틀리면 400 */
    static Map<String, Object> sanitize(Map<String, Object> in) {
        if (in == null) return null;
        if (AgentWorldState.containsForbidden(in))
            throw new ApiProblem(400, "REASONING_NOT_STORED", "Shadow 기록에 추론 원문 · 프롬프트는 저장하지 않습니다.");
        if (!VERSION.equals(in.get("v"))) throw bad("Shadow 기록 버전은 " + VERSION + " 입니다.");
        Object policy = in.get("executedPolicy");
        if (!("RULE".equals(policy) || "AI".equals(policy)) || !Boolean.FALSE.equals(in.get("aiExecuted")))
            throw new ApiProblem(400, "SHADOW_EXECUTION_FORBIDDEN", "Shadow Mode 에서는 규칙 행동만 실행합니다 (AI 추천 실행 불가).");
        if ("AI".equals(policy) && !(in.get("ai") instanceof Map<?, ?> a && Boolean.TRUE.equals(a.get("valid"))))
            throw new ApiProblem(400, "SHADOW_EXECUTION_FORBIDDEN", "검증을 통과하지 않은 AI 추천은 실행 정책 AI 로 남길 수 없습니다.");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("v", VERSION);
        out.put("correlationId", uuid(in.get("correlationId")));
        out.put("goalKey", text(in.get("goalKey"), 80));
        out.put("worldStateVersion", nonNegative(in.get("worldStateVersion")));
        out.put("ledgerVersion", nonNegative(in.get("ledgerVersion")));
        out.put("shortfall", nonNegative(in.get("shortfall")));
        out.put("coins", nonNegative(in.get("coins")));
        out.put("rule", rule(map(in.get("rule"), "rule")));
        out.put("ai", ai(map(in.get("ai"), "ai")));
        // 7단계: 판단 당시 목표 집 · 관찰한 대안 집 · 살 수 있는 집 (없으면 저장 안 함 — 옛 기록은 "기록 없음")
        if (in.get("home") instanceof Map<?, ?> h) out.put("home", home(cast(h)));
        out.put("candidates", candidates(in.get("candidates")));
        out.put("excluded", excluded(in.get("excluded")));
        out.put("model", text(in.get("model"), 80));
        out.put("promptVersion", text(in.get("promptVersion"), 40));
        out.put("inputSchema", text(in.get("inputSchema"), 40));
        out.put("outputSchema", text(in.get("outputSchema"), 40));
        out.put("latencyMs", nonNegative(in.get("latencyMs")));
        Map<String, Object> fb = in.get("fallback") instanceof Map<?, ?> m ? cast(m) : Map.of();
        Map<String, Object> fallback = new LinkedHashMap<>();
        fallback.put("used", Boolean.TRUE.equals(fb.get("used")));
        fallback.put("code", code(fb.get("code")));
        out.put("fallback", fallback);
        out.put("sameAction", Boolean.TRUE.equals(in.get("sameAction")));
        out.put("sameChoice", Boolean.TRUE.equals(in.get("sameChoice")));
        out.put("executedPolicy", "AI".equals(policy) ? "AI" : "RULE");
        out.put("aiExecuted", false);
        // 6단계 재계획: 버린 판단 id · 원인 코드 · 바뀐 집 사실 · 판단 전후 숫자 (정해진 칸만)
        if (in.get("replan") instanceof Map<?, ?> rp) out.put("replan", replan(cast(rp)));
        // 6단계 목표 변경: 목표 대신 허락한 대안 집을 고름
        if (in.get("targetSwitch") instanceof Map<?, ?> ts) out.put("targetSwitch", targetSwitch(cast(ts)));
        // 로컬 Qwen 연결: 판단 때 모델 연결 상태 (설정 모드와 별개) · 복구 뒤 첫 판단인지 · 끊긴 동안 건너뛴 판단 수
        if (in.get("link") instanceof Map<?, ?> lk) out.put("link", link(cast(lk)));
        // 경험 활용 (agent-experience-v1): 모델 입력에 보여 준 경험의 행동 키 · AI/RULE 수 · 끊긴 동안 결과 수 · 하네스가 막은 활동 (정해진 칸만)
        if (in.get("experience") instanceof Map<?, ?> ex) out.put("experience", experience(cast(ex)));
        // 운영 1회 ACTIVE 실행 ID (형식이 맞을 때만, AgentAiCitizenProdRun 이 허가한 ID 와 대조)
        if (in.get("prodRunId") instanceof String rid && AgentAiCitizenProdRun.RUN_ID.matcher(rid).matches()) out.put("prodRunId", rid);
        return out;
    }

    static final Pattern UUID_TEXT = Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");
    static final Pattern ACTIVITY = Pattern.compile("[a-z][a-z0-9_:-]{0,39}");

    private static Map<String, Object> experience(Map<String, Object> e) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("v", text(e.get("v"), 40));
        out.put("source", code(e.get("source")));
        out.put("provided", nonNegative(e.get("provided")));
        out.put("ai", nonNegative(e.get("ai")));
        out.put("rule", nonNegative(e.get("rule")));
        out.put("whileDown", nonNegative(e.get("whileDown")));
        out.put("chars", nonNegative(e.get("chars")));
        // 문제 C: 조회 통계 (없으면 null = "기록 없음", 0 으로 채우지 않음)
        out.put("windowHours", nonNegative(e.get("windowHours")));
        out.put("serverFinished", nonNegative(e.get("serverFinished")));
        out.put("serverReturned", nonNegative(e.get("serverReturned")));
        out.put("fetched", nonNegative(e.get("fetched")));
        out.put("relevant", nonNegative(e.get("relevant")));
        out.put("capped", e.get("capped") instanceof Boolean b ? b : null);
        out.put("limitReached", e.get("limitReached") instanceof Boolean b ? b : null);
        List<String> keys = new ArrayList<>();
        if (e.get("actionKeys") instanceof List<?> l)
            for (Object o : l.stream().limit(5).toList()) if (o instanceof String s && UUID_TEXT.matcher(s).matches()) keys.add(s.toLowerCase());
        out.put("actionKeys", keys);
        List<Map<String, Object>> blocked = new ArrayList<>();
        if (e.get("blocked") instanceof List<?> l)
            for (Object o : l.stream().limit(4).toList())
                if (o instanceof Map<?, ?> m && m.get("activity") instanceof String a && ACTIVITY.matcher(a).matches()) {
                    Map<String, Object> b = new LinkedHashMap<>();
                    b.put("activity", a);
                    b.put("code", code(m.get("code")));
                    b.put("until", text(m.get("until"), 40));
                    blocked.add(b);
                }
        out.put("blocked", blocked);
        return out;
    }

    private static Map<String, Object> link(Map<String, Object> l) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("transport", code(l.get("transport")));
        out.put("state", code(l.get("state")));
        out.put("resumed", Boolean.TRUE.equals(l.get("resumed")));
        out.put("downMs", nonNegative(l.get("downMs")));
        out.put("skippedWhileDown", nonNegative(l.get("skippedWhileDown")));
        out.put("failureCode", code(l.get("failureCode")));
        out.put("staleDiscarded", nonNegative(l.get("staleDiscarded")));
        return out;
    }

    private static Map<String, Object> home(Map<String, Object> h) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("target", h.get("target") instanceof Map<?, ?> t ? homeFact(cast(t), false) : null);
        List<Map<String, Object>> alts = new ArrayList<>();
        if (h.get("alternatives") instanceof List<?> l)
            for (Object o : l.stream().limit(4).toList()) if (o instanceof Map<?, ?> m) alts.add(homeFact(cast(m), true));
        out.put("alternatives", alts);
        List<String> buy = new ArrayList<>();
        if (h.get("buyCandidateIds") instanceof List<?> l)
            for (Object o : l.stream().limit(4).toList()) if (o instanceof String s && SAFE_ID.matcher(s).matches()) buy.add(s);
        out.put("buyCandidateIds", buy);
        return out;
    }

    private static Map<String, Object> homeFact(Map<String, Object> m, boolean withShortfall) {
        Map<String, Object> f = new LinkedHashMap<>();
        f.put("propertyId", m.get("propertyId") instanceof String s && SAFE_ID.matcher(s).matches() ? s : null);
        f.put("name", AgentMind.summary(text(m.get("name"), 40)));
        f.put("price", nonNegative(m.get("price")));
        f.put("status", code(m.get("status")));
        if (withShortfall) f.put("shortfall", nonNegative(m.get("shortfall")));
        return f;
    }

    /**
     * 7단계: 판단 결과에 붙는 실행 사실 (실행기가 서버 precheck · 스냅샷 · 코인 원장에서 읽은 값). 정해진 칸만, 모르는 키는 버림.
     * null 이면 저장하지 않는다. 숨은 추론 · 프롬프트 키가 있으면 400.
     */
    static Map<String, Object> outcomeFacts(Map<String, Object> in) {
        if (in == null || in.isEmpty()) return null;
        if (AgentWorldState.containsForbidden(in))
            throw new ApiProblem(400, "REASONING_NOT_STORED", "판단 결과에 추론 원문 · 프롬프트는 저장하지 않습니다.");
        Map<String, Object> out = new LinkedHashMap<>();
        if (in.get("check") instanceof Map<?, ?> c) {
            Map<String, Object> m = cast(c), check = new LinkedHashMap<>();
            check.put("verdict", code(m.get("verdict")));
            check.put("code", code(m.get("code")));
            check.put("price", nonNegative(m.get("price")));
            check.put("priceRevision", nonNegative(m.get("priceRevision")));
            check.put("saleStatus", code(m.get("saleStatus")));
            check.put("coins", nonNegative(m.get("coins")));
            check.put("ledgerVersion", nonNegative(m.get("ledgerVersion")));
            out.put("check", check);
        }
        if (in.get("changes") instanceof List<?>) out.put("changes", replan(Map.of("changes", in.get("changes"))).get("changes"));
        for (String k : List.of("coinsBefore", "coinsAfter", "fishBefore", "fishAfter", "caught", "sold", "homesBefore", "homesAfter", "paidPrice"))
            if (in.containsKey(k)) out.put(k, nonNegative(in.get(k)));
        if (in.get("coinCauses") instanceof Map<?, ?> cc) {
            Map<String, Object> causes = new LinkedHashMap<>();
            for (Map.Entry<?, ?> e : cc.entrySet().stream().limit(8).toList())
                if (e.getKey() instanceof String k && CODE.matcher(k).matches() && e.getValue() instanceof Number n) causes.put(k, n.longValue());
            out.put("coinCauses", causes);
        }
        if (in.containsKey("propertyId"))
            out.put("propertyId", in.get("propertyId") instanceof String s && SAFE_ID.matcher(s).matches() ? s : null);
        if (in.containsKey("recovery")) out.put("recovery", code(in.get("recovery")));
        if (in.containsKey("apiCode")) out.put("apiCode", code(in.get("apiCode")));
        return out;
    }

    private static Map<String, Object> replan(Map<String, Object> r) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("fromDecisionId", nonNegative(r.get("fromDecisionId")));
        out.put("cause", code(r.get("cause")));
        List<Map<String, Object>> changes = new ArrayList<>();
        if (r.get("changes") instanceof List<?> l) {
            for (Object o : l.stream().limit(4).toList()) {
                if (!(o instanceof Map<?, ?> m)) continue;
                Map<String, Object> c = new LinkedHashMap<>();
                c.put("propertyId", m.get("propertyId") instanceof String s && SAFE_ID.matcher(s).matches() ? s : null);
                c.put("field", "price".equals(m.get("field")) || "status".equals(m.get("field")) ? m.get("field") : null);
                c.put("from", changeValue(m.get("from")));
                c.put("to", changeValue(m.get("to")));
                c.put("code", code(m.get("code")));
                changes.add(c);
            }
        }
        out.put("changes", changes);
        out.put("before", replanFacts(r.get("before")));
        out.put("after", replanFacts(r.get("after")));
        return out;
    }

    /** 바뀐 값: 가격은 숫자 그대로, 판매 상태는 코드 (그 밖은 버림) */
    private static Object changeValue(Object v) {
        if (v instanceof Number) return nonNegative(v);
        if (v instanceof String s) return code(s);
        return null;
    }

    private static Map<String, Object> replanFacts(Object v) {
        Map<String, Object> f = v instanceof Map<?, ?> m ? cast(m) : Map.of();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("targetPropertyId", f.get("targetPropertyId") instanceof String s && SAFE_ID.matcher(s).matches() ? s : null);
        out.put("targetPrice", nonNegative(f.get("targetPrice")));
        out.put("targetStatus", code(f.get("targetStatus")));
        out.put("shortfall", nonNegative(f.get("shortfall")));
        out.put("coins", nonNegative(f.get("coins")));
        out.put("ledgerVersion", nonNegative(f.get("ledgerVersion")));
        out.put("worldStateVersion", nonNegative(f.get("worldStateVersion")));
        return out;
    }

    private static Map<String, Object> targetSwitch(Map<String, Object> t) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("fromPropertyId", t.get("fromPropertyId") instanceof String s && SAFE_ID.matcher(s).matches() ? s : null);
        out.put("toPropertyId", t.get("toPropertyId") instanceof String s && SAFE_ID.matcher(s).matches() ? s : null);
        out.put("fromPrice", nonNegative(t.get("fromPrice")));
        out.put("toPrice", nonNegative(t.get("toPrice")));
        out.put("fromShortfall", nonNegative(t.get("fromShortfall")));
        out.put("toShortfall", nonNegative(t.get("toShortfall")));
        out.put("reasonSummary", AgentMind.summary(text(t.get("reasonSummary"), 300)));
        return out;
    }

    private static Map<String, Object> rule(Map<String, Object> r) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("pick", text(r.get("pick"), 40));
        out.put("action", action(r.get("action"), true));
        out.put("arguments", arguments(r.get("arguments")));
        out.put("source", r.get("source") instanceof String s && SOURCES.contains(s) ? s : "rule");
        out.put("reasonCode", code(r.get("reasonCode")));
        out.put("reasonSummary", AgentMind.summary(text(r.get("reasonSummary"), 300)));
        return out;
    }

    private static Map<String, Object> ai(Map<String, Object> a) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("action", action(a.get("action"), false));
        out.put("arguments", a.get("arguments") == null ? null : arguments(a.get("arguments")));
        out.put("reasonSummary", AgentMind.summary(text(a.get("reasonSummary"), 300)));
        out.put("valid", Boolean.TRUE.equals(a.get("valid")));
        out.put("allowed", Boolean.TRUE.equals(a.get("allowed")));
        out.put("code", code(a.get("code")));
        out.put("detail", AgentMind.summary(text(a.get("detail"), 300)));
        out.put("targetChange", Boolean.TRUE.equals(a.get("targetChange")));
        out.put("jsonParsed", Boolean.TRUE.equals(a.get("jsonParsed")));
        out.put("retries", nonNegative(a.get("retries")));
        out.put("modelCalls", nonNegative(a.get("modelCalls")));
        return out;
    }

    private static List<Map<String, Object>> candidates(Object v) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (!(v instanceof List<?> l)) return out;
        for (Object o : l.stream().limit(8).toList()) {
            if (!(o instanceof Map<?, ?> m)) continue;
            String a = action(m.get("action"), false);
            if (a == null) continue;
            Map<String, Object> c = new LinkedHashMap<>();
            c.put("action", a);
            c.put("allowed", Boolean.TRUE.equals(m.get("allowed")));
            out.add(c);
        }
        return out;
    }

    private static List<Map<String, Object>> excluded(Object v) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (!(v instanceof List<?> l)) return out;
        for (Object o : l.stream().limit(12).toList()) {
            if (!(o instanceof Map<?, ?> m) || !(m.get("id") instanceof String id) || !SAFE_ID.matcher(id).matches()) continue;
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("id", id);
            e.put("reason", code(m.get("reason")));
            out.add(e);
        }
        return out;
    }

    private static Map<String, Object> arguments(Object v) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (!(v instanceof Map<?, ?> m)) return out;
        for (Map.Entry<?, ?> e : m.entrySet()) {
            if (e.getKey() instanceof String k && ARG_KEYS.contains(k) && e.getValue() instanceof String s && SAFE_ID.matcher(s).matches())
                out.put(k, s);
        }
        return out;
    }

    private static String action(Object v, boolean required) {
        if (v instanceof String s && (ACTION.matcher(s).matches())) return s;
        if (required) throw bad("Shadow 기록의 규칙 행동이 올바르지 않습니다.");
        return null;
    }

    private static String code(Object v) {
        return v instanceof String s && CODE.matcher(s).matches() ? s : null;
    }

    private static String uuid(Object v) {
        try {
            return UUID.fromString(String.valueOf(v)).toString();
        } catch (IllegalArgumentException e) {
            throw bad("Shadow 기록의 correlationId 는 UUID 입니다.");
        }
    }

    private static String text(Object v, int max) {
        if (!(v instanceof String s) || s.isBlank()) return null;
        return AgentMind.clip(s.strip(), max);
    }

    private static Long nonNegative(Object v) {
        return v instanceof Number n && n.longValue() >= 0 ? n.longValue() : null;
    }

    private static Map<String, Object> map(Object v, String name) {
        if (v instanceof Map<?, ?> m) return cast(m);
        throw bad("Shadow 기록에 " + name + " 칸이 필요합니다.");
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> cast(Map<?, ?> m) {
        return (Map<String, Object>) m;
    }

    private static ApiProblem bad(String message) {
        return new ApiProblem(400, "INVALID_REQUEST", message);
    }
}
