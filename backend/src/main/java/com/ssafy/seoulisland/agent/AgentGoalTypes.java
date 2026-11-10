package com.ssafy.seoulisland.agent;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 에이전트 목표 종류 (2026-11-07). 카드 {@code goalTypes} 에 1~3개를 섞어 담는다 (예: 수산생물 도감 + 집 사기).
 * 실행기 planner.mjs 가 종류마다 장기 목표를 만들고, life.mjs 가 종류마다 활동 가중치를 곱한다.
 * 완료는 서버가 원장으로만 판정한다 (AgentGoals DONE_KEYS).
 */
public final class AgentGoalTypes {

    /** code → { label, wish(카드 꿈 문장), likes(취향에 더할 것) } */
    public record GoalType(String code, String label, String wish, List<String> likes) {
    }

    public static final List<GoalType> ALL = List.of(
            new GoalType("RICH", "돈 많이 벌기", "돈 많이 벌기", List.of("fishing", "minigame")),
            new GoalType("EFFICIENT", "적게 일하고 효율적으로 벌기", "적당히 벌고 쉬기", List.of("fishing")),
            new GoalType("FASHIONISTA", "패셔니스타", "옷 모으기", List.of("shopping")),
            new GoalType("FURNITURE", "가구 욕심", "집 꾸미기", List.of("home", "shopping")),
            new GoalType("GAME_ADDICT", "게임 중독", "미니게임 고수", List.of("minigame", "kart")),
            new GoalType("GAMBLER", "도박 중독", "카지노 대박", List.of("casino")),
            new GoalType("FISH_DEX", "수산생물 도감 채우기", "수산생물 도감 200종 채우기", List.of("fishing")),
            new GoalType("HOME_OWNER", "집 사기", "내 집 마련", List.of("home")),
            new GoalType("CAR_LOVER", "차 사기", "내 차 갖기", List.of("kart")),
            new GoalType("STORY", "메인스토리 끝까지", "메인스토리 끝까지", List.of("story")),
            new GoalType("SOCIAL", "친구 많이 사귀기", "친구 많이 만들기", List.of("chat")),
            new GoalType("EXPLORER", "섬 구석구석 탐험", "서울섬 맛집 도장깨기", List.of("explore")));

    public static final List<String> CODES = ALL.stream().map(GoalType::code).toList();

    private AgentGoalTypes() {
    }

    public static GoalType of(String code) {
        return ALL.stream().filter(g -> g.code().equals(code)).findFirst().orElse(null);
    }

    /** 카드 검사: 1~3개, 정해진 목록에서만, 저축 성향이 아주 높으면(80+) 도박 중독은 안 됨 */
    static List<String> normalize(Object raw, int saving, String casino) {
        if (raw == null || (raw instanceof List<?> empty && empty.isEmpty())) return List.of();
        if (!(raw instanceof List<?> list) || list.size() > 3)
            throw new ApiProblem(400, "INVALID_CARD", "목표 종류는 1~3개입니다.");
        List<String> out = new ArrayList<>();
        for (Object o : list) {
            String code = String.valueOf(o);
            if (!CODES.contains(code)) throw new ApiProblem(400, "UNKNOWN_GOAL_TYPE", "없는 목표 종류: " + code);
            if (!out.contains(code)) out.add(code);
        }
        if (out.contains("GAMBLER") && (saving >= 80 || "never".equals(casino)))
            throw new ApiProblem(400, "CONTRADICTORY_CARD", "저축 성향이 아주 높거나 카지노를 안 하면 도박 중독 목표를 가질 수 없습니다.");
        return out;
    }

    /** 무작위로 1~3개 섞기. 서로 비슷한 것(돈 많이 벌기 + 효율적으로 벌기)은 같이 뽑지 않는다 */
    public static List<String> draw(Random rng) {
        List<String> pool = new ArrayList<>(CODES);
        java.util.Collections.shuffle(pool, rng);
        int n = 1 + rng.nextInt(3);
        List<String> out = new ArrayList<>();
        for (String c : pool) {
            if (out.size() >= n) break;
            if ((c.equals("RICH") && out.contains("EFFICIENT")) || (c.equals("EFFICIENT") && out.contains("RICH"))) continue;
            out.add(c);
        }
        return out;
    }

    /** 이 목표가 지금 고른 것 · 성향과 부딪히는지: 도박 중독은 저축 savingLimit 이상 · 카지노 안 함과, 돈 많이 벌기 ↔ 효율적으로 벌기 */
    static boolean conflicts(String code, List<String> chosen, int saving, String casino, int savingLimit) {
        if ("GAMBLER".equals(code) && (saving >= savingLimit || "never".equals(casino))) return true;
        return ("RICH".equals(code) && chosen.contains("EFFICIENT")) || ("EFFICIENT".equals(code) && chosen.contains("RICH"));
    }

    /**
     * 부딪히는 목표를 지우지 않고 다른 목표로 다시 뽑는다 (2026-11-07). 결과는 늘 1~3개 · 중복 없음 · 서로 · 성향과 안 부딪힘.
     * 입력이 비어 있으면 1~3개를 새로 뽑는다.
     */
    public static List<String> resolve(List<String> codes, int saving, String casino, int savingLimit, Random rng) {
        List<String> wanted = codes == null || codes.isEmpty() ? draw(rng) : codes;
        int size = Math.max(1, Math.min(3, wanted.size()));
        List<String> out = new ArrayList<>();
        for (String c : wanted) {
            if (out.size() >= size) break;
            if (CODES.contains(c) && !out.contains(c) && !conflicts(c, out, saving, casino, savingLimit)) out.add(c);
        }
        List<String> pool = new ArrayList<>(CODES);
        java.util.Collections.shuffle(pool, rng);
        for (String c : pool) {
            if (out.size() >= size) break;
            if (!out.contains(c) && !wanted.contains(c) && !conflicts(c, out, saving, casino, savingLimit)) out.add(c);
        }
        return out;
    }

    /** 관리자 선택 화면용 목록 */
    public static List<Map<String, Object>> options() {
        return ALL.stream().map(g -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", g.code());
            m.put("label", g.label());
            m.put("wish", g.wish());
            return m;
        }).toList();
    }
}
