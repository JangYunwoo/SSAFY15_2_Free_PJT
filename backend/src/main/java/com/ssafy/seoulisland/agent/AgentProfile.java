package com.ssafy.seoulisland.agent;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 행동 프로필 (로드맵 15단계, docs/designs/agent-population.md): 접속 시간대 · 세션 길이 · 선호/가끔/거의 안 하는 활동 · 반복 허용 ·
 * 새 콘텐츠 시도 · 채팅 빈도 · 같이 놀기 · 저축/소비/대출 성향 · 첫 집 · 차 목표.
 * 사람 집단 분포(20명 이상 익명 집계)에서 뽑되 성격 · 목표와 모순되지 않게 서버가 검사한다.
 */
public final class AgentProfile {

    public static final List<String> ACTIVITIES = HumanBehaviorAnalysis.ACTIVITIES;
    public static final List<String> SPENDING_STYLES = List.of("saver", "balanced", "spender");
    public static final List<String> LOAN = List.of("none", "safe", "bold");
    public static final List<String> HOME_TYPES = List.of("any", "apartment", "house");
    public static final List<String> TIERS = List.of("starter", "mid", "premium");
    public static final List<String> CAR_FINAL = List.of("none", "practical", "sporty", "super");
    public static final List<String> CHAT = List.of("low", "mid", "high");

    private AgentProfile() {
    }

    /** 카드 성향 → 활동 이름 */
    static String activityOfStat(String stat) {
        return switch (stat) {
            case "life" -> "fishing";
            case "minigame" -> "minigame";
            case "social" -> "chat";
            case "explore" -> "explore";
            default -> "story";
        };
    }

    /**
     * 프로필 뽑기. population 이 usable 이면 접속 시간 · 세션 길이를 사람 분포에서 뽑고, 아니면 무난한 기본값.
     * 평균으로 모이지 않게 성향 · 위험 · 저축에 따라 넓게 흩어 놓는다
     */
    @SuppressWarnings("unchecked")
    public static Map<String, Object> draw(Map<String, Object> card, Map<String, Object> population, Random rng) {
        Map<String, Object> stats = (Map<String, Object>) card.get("stats");
        List<String> dislikes = card.get("dislikes") instanceof List<?> d ? (List<String>) d : List.of();
        List<String> likes = card.get("likes") instanceof List<?> l ? (List<String>) l : List.of();
        int saving = ((Number) card.getOrDefault("saving", 50)).intValue(), risk = ((Number) card.getOrDefault("risk", 50)).intValue();
        int talk = ((Number) card.getOrDefault("talk", 50)).intValue();
        String casino = String.valueOf(card.getOrDefault("casino", "rarely"));
        boolean usable = population != null && Boolean.TRUE.equals(population.get("usable"));

        // 접속 시간대: 사람 시간대 분포에서 한 시각을 뽑아 2~6시간 창
        int peak;
        if (usable && population.get("hourly") instanceof List<?> hourly && hourly.size() == 24) {
            double total = hourly.stream().mapToDouble(x -> ((Number) x).doubleValue()).sum(), r = rng.nextDouble() * total;
            peak = 20;
            for (int h = 0; h < 24; h++) { r -= ((Number) hourly.get(h)).doubleValue(); if (r <= 0) { peak = h; break; } }
        } else peak = new int[] { 8, 12, 13, 19, 20, 21, 22, 23 }[rng.nextInt(8)];
        int span = 2 + rng.nextInt(5);
        int start = Math.floorMod(peak - span / 2, 24);
        // 세션 길이: 사람 p25~p75 사이 (없으면 20~90분), 가끔 긴 세션형
        double lo = 20, hi = 90;
        if (usable && population.get("sessionMinutes") instanceof Map<?, ?> sm) {
            lo = Math.max(10, ((Number) ((Map<String, Object>) sm).getOrDefault("p25", 20)).doubleValue());
            hi = Math.max(lo + 5, ((Number) ((Map<String, Object>) sm).getOrDefault("p75", 90)).doubleValue());
        }
        int session = (int) Math.round(lo + (hi - lo) * rng.nextDouble()) * (rng.nextInt(6) == 0 ? 2 : 1);

        // 선호 · 가끔 · 거의 안 함: 성향 순서 + 좋아하는 것, 싫어하는 건 거의 안 함으로
        List<String> order = new ArrayList<>(stats.keySet());
        order.sort((a, b) -> Integer.compare(((Number) stats.get(b)).intValue(), ((Number) stats.get(a)).intValue()));
        Set<String> fav = new LinkedHashSet<>();
        for (String l : likes) if (ACTIVITIES.contains(l)) fav.add(l);
        if (likes.contains("kart")) fav.add("minigame");
        for (String s : order) if (fav.size() < 2) fav.add(activityOfStat(s));
        if (fav.size() < 4 && rng.nextBoolean()) fav.add(activityOfStat(order.get(1)));
        fav.removeIf(a -> dislikes.contains(a) || ("casino".equals(a) && "never".equals(casino)));
        if (fav.isEmpty()) fav.add("explore");
        List<String> favorites = new ArrayList<>(fav).subList(0, Math.min(4, fav.size()));
        Set<String> rare = new LinkedHashSet<>();
        for (String d : dislikes) if (ACTIVITIES.contains(d)) rare.add(d);
        if ("never".equals(casino)) rare.add("casino");
        rare.add(activityOfStat(order.get(order.size() - 1)));
        rare.removeAll(favorites);
        List<String> occasional = new ArrayList<>();
        for (String a : ACTIVITIES) if (!favorites.contains(a) && !rare.contains(a) && occasional.size() < 5) occasional.add(a);

        Map<String, Object> p = new LinkedHashMap<>();
        p.put("activeHours", List.of(start, Math.floorMod(start + span, 24)));
        p.put("sessionMinutes", Math.max(10, Math.min(240, session)));
        p.put("favorites", favorites);
        p.put("occasional", occasional);
        p.put("rare", new ArrayList<>(rare));
        p.put("repeatLimit", 2 + rng.nextInt(4));
        p.put("novelty", Math.round((0.05 + rng.nextDouble() * 0.35) * 100) / 100.0);
        p.put("chatRate", talk >= 70 ? "high" : talk >= 35 ? "mid" : "low");
        p.put("together", Math.max(0, Math.min(100, ((Number) stats.getOrDefault("social", 50)).intValue() + rng.nextInt(21) - 10)));
        p.put("spendingStyle", saving >= 70 ? "saver" : saving <= 35 ? "spender" : "balanced");
        p.put("loanTolerance", risk <= 30 ? "none" : risk >= 70 ? "bold" : "safe");
        String wish = String.valueOf(card.getOrDefault("wish", ""));
        p.put("homeGoal", Map.of(
                "type", wish.contains("아파트") ? "apartment" : wish.contains("집") ? "house" : new String[] { "any", "apartment", "house" }[rng.nextInt(3)],
                "tier", wish.contains("아파트") && saving >= 60 ? "premium" : saving >= 70 ? "mid" : rng.nextInt(3) == 0 ? "mid" : "starter"));
        String carFinal = wish.contains("슈퍼카") ? "super" : wish.contains("레이싱") ? "sporty" : wish.contains("차") ? "practical"
                : risk >= 70 ? "sporty" : rng.nextInt(3) == 0 ? "none" : "practical";
        p.put("carGoal", Map.of("final", carFinal, "intermediate", "super".equals(carFinal) || ("sporty".equals(carFinal) && saving < 60)));
        return p;
    }

    /** 카드의 profile 칸 검사 (없으면 null — 옛 카드는 개인 성향만으로 산다) */
    @SuppressWarnings("unchecked")
    public static Map<String, Object> normalize(Object raw, List<String> dislikes, String casino, int saving, int risk) {
        if (raw == null) return null;
        if (!(raw instanceof Map<?, ?> m0)) throw new ApiProblem(400, "INVALID_CARD", "profile 은 객체입니다.");
        Map<String, Object> m = (Map<String, Object>) m0;
        Map<String, Object> p = new LinkedHashMap<>();
        Object hours = m.get("activeHours");
        if (!(hours instanceof List<?> hl) || hl.size() != 2 || hl.stream().anyMatch(x -> !(x instanceof Number n) || n.intValue() < 0 || n.intValue() > 23))
            throw new ApiProblem(400, "INVALID_CARD", "profile.activeHours 는 [시작, 끝] 0~23 시각입니다.");
        p.put("activeHours", List.of(((Number) hl.get(0)).intValue(), ((Number) hl.get(1)).intValue()));
        p.put("sessionMinutes", range(m, "sessionMinutes", 10, 240, 60));
        List<String> fav = acts(m, "favorites", 1, 4), occ = acts(m, "occasional", 0, 6), rare = acts(m, "rare", 0, 6);
        if (fav.stream().anyMatch(rare::contains) || fav.stream().anyMatch(occ::contains))
            throw new ApiProblem(400, "CONTRADICTORY_CARD", "선호 활동이 가끔 · 거의 안 하는 활동에도 있습니다.");
        if (fav.stream().anyMatch(dislikes::contains)) throw new ApiProblem(400, "CONTRADICTORY_CARD", "싫어하는 것을 선호 활동으로 둘 수 없습니다.");
        if (fav.contains("casino") && "never".equals(casino)) throw new ApiProblem(400, "CONTRADICTORY_CARD", "카지노를 안 하면 카지노를 선호할 수 없습니다.");
        p.put("favorites", fav);
        p.put("occasional", occ);
        p.put("rare", rare);
        p.put("repeatLimit", range(m, "repeatLimit", 1, 6, 3));
        Object nov = m.getOrDefault("novelty", 0.2);
        if (!(nov instanceof Number n) || n.doubleValue() < 0 || n.doubleValue() > 0.6) throw new ApiProblem(400, "INVALID_CARD", "profile.novelty 는 0~0.6 입니다.");
        p.put("novelty", n.doubleValue());
        p.put("chatRate", oneOf(m, "chatRate", CHAT, "mid"));
        p.put("together", range(m, "together", 0, 100, 50));
        String spending = oneOf(m, "spendingStyle", SPENDING_STYLES, "balanced"), loan = oneOf(m, "loanTolerance", LOAN, "safe");
        if ("spender".equals(spending) && saving >= 80) throw new ApiProblem(400, "CONTRADICTORY_CARD", "저축 성향이 아주 높으면 spender 가 아닙니다.");
        if ("bold".equals(loan) && risk <= 20) throw new ApiProblem(400, "CONTRADICTORY_CARD", "위험을 싫어하면 대출을 과감하게 쓰지 않습니다.");
        p.put("spendingStyle", spending);
        p.put("loanTolerance", loan);
        Map<String, Object> home = m.get("homeGoal") instanceof Map<?, ?> h ? (Map<String, Object>) h : Map.of();
        p.put("homeGoal", Map.of("type", oneOf(home, "type", HOME_TYPES, "any"), "tier", oneOf(home, "tier", TIERS, "starter")));
        Map<String, Object> car = m.get("carGoal") instanceof Map<?, ?> c ? (Map<String, Object>) c : Map.of();
        p.put("carGoal", Map.of("final", oneOf(car, "final", CAR_FINAL, "practical"), "intermediate", Boolean.TRUE.equals(car.get("intermediate"))));
        return p;
    }

    private static int range(Map<String, Object> m, String key, int min, int max, int fallback) {
        Object v = m.getOrDefault(key, fallback);
        if (!(v instanceof Number n) || n.intValue() < min || n.intValue() > max) throw new ApiProblem(400, "INVALID_CARD", "profile." + key + " 은(는) " + min + "~" + max + " 입니다.");
        return n.intValue();
    }

    private static String oneOf(Map<String, Object> m, String key, List<String> allowed, String fallback) {
        String v = String.valueOf(m.getOrDefault(key, fallback));
        if (!allowed.contains(v)) throw new ApiProblem(400, "INVALID_CARD", "profile." + key + " 은(는) " + allowed + " 중 하나입니다.");
        return v;
    }

    @SuppressWarnings("unchecked")
    private static List<String> acts(Map<String, Object> m, String key, int min, int max) {
        Object v = m.getOrDefault(key, List.of());
        if (!(v instanceof List<?> l) || l.size() < min || l.size() > max) throw new ApiProblem(400, "INVALID_CARD", "profile." + key + " 은(는) 활동 " + min + "~" + max + "개입니다.");
        List<String> out = new ArrayList<>();
        for (Object o : l) {
            if (!ACTIVITIES.contains(String.valueOf(o))) throw new ApiProblem(400, "UNKNOWN_CONTENT", "profile." + key + ": 게임에 없는 활동 " + o);
            if (!out.contains(String.valueOf(o))) out.add(String.valueOf(o));
        }
        return out;
    }
}
