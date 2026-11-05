package com.ssafy.seoulisland.learning;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.List;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.QuestService;

public final class LearningRules {
    public record Title(int requiredXp, String label) {}
    public static final List<Title> TITLES = List.of(new Title(0, "교육생"), new Title(200, "프로젝트 입문자"),
            new Title(500, "주니어 개발자"), new Title(1000, "시니어 개발자"), new Title(2000, "동글서울 테크 리더"));
    static final int DAILY_CAP = 200;
    static final Map<Integer, Integer> REWARDS = Map.of(30, 20, 120, 60, 240, 100, 480, 160);
    /** 멀티캠퍼스에서 처음 학습(30분 이상)을 마치고 보상을 받으면 한 번 주는 옷 (옷가게에서도 파는 싸피 후드 블루 · 이미 있으면 안 줌) */
    static final String FIRST_STUDY_GIFT = "ssafy_hood_blue";
    static final int FIRST_STUDY_GIFT_MINUTES = 30;

    private LearningRules() {}

    static int reward(int minutes) {
        Integer reward = REWARDS.get(minutes);
        if (reward == null) throw new ApiProblem(400, "INVALID_STUDY_DURATION", "학습 시간은 30분, 2시간, 4시간, 8시간 중에서 골라 주세요.");
        return reward;
    }

    static Instant periodStart(Instant at) { return QuestService.periodStart(at); }

    static String title(int xp) {
        return TITLES.stream().filter(t -> xp >= t.requiredXp()).reduce((a, b) -> b).orElse(TITLES.getFirst()).label();
    }

    static Map<String, Object> nextTitle(int xp) {
        var out = new LinkedHashMap<String, Object>();
        var next = TITLES.stream().filter(t -> xp < t.requiredXp()).findFirst();
        if (next.isEmpty()) return Map.of();
        out.put("title", next.get().label());
        out.put("requiredXp", next.get().requiredXp());
        out.put("remainingXp", ((Integer) out.get("requiredXp")) - xp);
        out.put("incomeBonusPercent", com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.percent((Integer) out.get("requiredXp")));
        return out;
    }
}
