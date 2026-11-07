package com.ssafy.seoulisland.agent;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 관리자 카드 화면의 선택 목록 (2026-11-07). 칸마다 정해진 항목에서 고르거나 무작위로 채운다. */
public final class AgentOptions {

    private AgentOptions() {
    }

    /** 성격 · 말투 · 경제 성향 코드 (화면 목록: frontend/admin/agentCardOptions.js) */
    public static final List<String> PERSONALITY = List.of("CHEERFUL", "CALM", "COMPETITIVE", "CURIOUS", "SHY", "PLANNER", "FREE");
    public static final List<String> SPEECH = List.of("SHORT", "PLAYFUL", "CASUAL", "SOFT_POLITE", "CHEERY_POLITE");
    public static final List<String> ECONOMY = List.of("SAVER", "BALANCED", "SPENDER", "RISKY", "MINIMAL");

    static final Map<String, String> PERSONALITY_LABEL = Map.of("CHEERFUL", "활발한 분위기 메이커", "CALM", "느긋한 생활인",
            "COMPETITIVE", "승부욕 강한 게이머", "CURIOUS", "호기심 많은 산책러", "SHY", "낯가리는 조용한 유저", "PLANNER", "계산 빠른 계획형",
            "FREE", "즉흥적인 자유인");
    static final Map<String, String> SPEECH_TEXT = Map.of("SHORT", "짧은 반말", "PLAYFUL", "장난 많은 반말, ㅋㅋ 많음", "CASUAL", "편한 반말",
            "SOFT_POLITE", "부드러운 존댓말", "CHEERY_POLITE", "존댓말, 이모티콘 (ㅎㅎ)");

    /** 가장 높은 성향 → 어울리는 성격 종류 후보 */
    static String personalityFor(String topStat, java.util.Random rng) {
        List<String> pool = switch (topStat) {
            case "social" -> List.of("CHEERFUL", "FREE");
            case "minigame" -> List.of("COMPETITIVE");
            case "explore" -> List.of("CURIOUS", "FREE");
            case "life" -> List.of("CALM", "SHY");
            default -> List.of("PLANNER", "CALM");
        };
        return pool.get(rng.nextInt(pool.size()));
    }

    /** 저축 · 위험 값 → 경제 성향 종류 */
    static String economyOf(int saving, int risk) {
        if (saving >= 75 && risk <= 35) return "SAVER";
        if (risk >= 70 && saving <= 35) return "RISKY";
        if (saving <= 40) return "SPENDER";
        if (risk <= 45 && saving >= 50 && saving <= 70) return "MINIMAL";
        return "BALANCED";
    }

    public static Map<String, Object> all() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("goalTypes", AgentGoalTypes.options());
        out.put("personalityTypes", PERSONALITY);
        out.put("speechTypes", SPEECH);
        out.put("economyTypes", ECONOMY);
        return out;
    }

    /** 카드의 종류 칸 검사 (없으면 그대로, 있으면 목록 안에서만) */
    static void copyTypes(Map<String, Object> in, Map<String, Object> card) {
        type(in, card, "personalityType", PERSONALITY);
        type(in, card, "speechType", SPEECH);
        type(in, card, "economyType", ECONOMY);
    }

    private static void type(Map<String, Object> in, Map<String, Object> card, String key, List<String> allowed) {
        Object v = in.get(key);
        if (v == null || String.valueOf(v).isBlank()) return;
        if (!allowed.contains(String.valueOf(v)))
            throw new com.ssafy.seoulisland.mvp.ApiProblem(400, "INVALID_CARD", key + " 은(는) " + String.join(" · ", allowed) + " 중 하나입니다.");
        card.put(key, String.valueOf(v));
    }
}
