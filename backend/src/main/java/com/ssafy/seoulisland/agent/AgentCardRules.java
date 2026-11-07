package com.ssafy.seoulisland.agent;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 에이전트 카드 검사 (로드맵 11단계 생성 화면 · 12단계 자동 생성기가 같이 쓴다).
 * 값 범위 · 허용 목록(실제 구현된 콘텐츠) · 서로 모순되는 설정을 서버가 막는다.
 */
public final class AgentCardRules {

    /** 좋아하는 것 · 싫어하는 것: 실제 실행기가 할 수 있는 콘텐츠만 */
    public static final List<String> CONTENT = List.of("fishing", "farming", "minigame", "kart", "chat", "explore", "home", "casino", "story", "shopping");
    public static final List<String> STATS = List.of("life", "story", "minigame", "social", "explore");
    public static final List<String> CASINO = List.of("never", "rarely", "sometimes", "often");
    public static final List<String> SPENDING = List.of("home", "car", "style", "furniture", "savings");
    static final Pattern NICKNAME = Pattern.compile("^[^\\p{Cc}\\p{Cf}\\s][^\\p{Cc}\\p{Cf}]{0,7}$");
    static final Pattern COLOR = Pattern.compile("^#[0-9a-fA-F]{6}$");

    private AgentCardRules() {
    }

    static String text(Map<String, Object> in, String key, int max, boolean required) {
        Object v = in.get(key);
        String s = v == null ? "" : String.valueOf(v).strip();
        if ((required && s.isEmpty()) || s.length() > max) throw new ApiProblem(400, "INVALID_CARD", key + " 은(는) 1~" + max + "자입니다.");
        if (AgentMemory.sensitive(s)) throw new ApiProblem(400, "INVALID_CARD", key + " 에 개인정보처럼 보이는 글이 있습니다.");
        return s;
    }

    static int number(Map<String, Object> in, String key, int fallback) {
        Object v = in.get(key);
        if (v == null) return fallback;
        if (!(v instanceof Number n) || n.doubleValue() < 0 || n.doubleValue() > 100 || n.doubleValue() != Math.rint(n.doubleValue()))
            throw new ApiProblem(400, "INVALID_CARD", key + " 은(는) 0~100 정수입니다.");
        return n.intValue();
    }

    @SuppressWarnings("unchecked")
    static List<String> list(Map<String, Object> in, String key, List<String> allowed, int max) {
        Object v = in.get(key);
        if (v == null) return List.of();
        if (!(v instanceof List<?> raw) || raw.size() > max) throw new ApiProblem(400, "INVALID_CARD", key + " 은(는) 목록(최대 " + max + "개)입니다.");
        Set<String> out = new LinkedHashSet<>();
        for (Object o : raw) {
            if (!allowed.contains(String.valueOf(o))) throw new ApiProblem(400, "UNKNOWN_CONTENT", key + ": 게임에 없는 항목 " + o);
            out.add(String.valueOf(o));
        }
        return new ArrayList<>(out);
    }

    /** 검사하고 실행기 카드 모양으로 정리한다 (loginId 는 호출한 쪽이 붙인다). 모순: 같은 걸 좋아하고 싫어함 · 저축형인데 카지노 적극 등 */
    @SuppressWarnings("unchecked")
    public static Map<String, Object> normalize(Map<String, Object> in) {
        if (in == null) throw new ApiProblem(400, "INVALID_CARD", "카드가 비어 있습니다.");
        String nickname = text(in, "nickname", 8, true);
        if (!NICKNAME.matcher(nickname).matches()) throw new ApiProblem(400, "INVALID_NICKNAME", "닉네임은 1~8글자입니다.");
        // 15단계: 게임이 그릴 수 있는 글자(한글 · 라틴 · 숫자 · 가나 · 한자)만, 유명인 · 브랜드 · 운영자 · 욕설 금지
        if (!AgentIdentity.DISPLAYABLE.matcher(nickname).matches())
            throw new ApiProblem(400, "INVALID_NICKNAME", "닉네임은 한글 · 영문 · 숫자 · 일본어 · 한자만 씁니다.");
        String bannedWord = AgentIdentity.banned(nickname);
        if (bannedWord != null) throw new ApiProblem(400, "BANNED_NICKNAME", "금칙어 · 브랜드 · 운영자 이름은 쓸 수 없습니다 (" + bannedWord + ").");
        String gender = String.valueOf(in.get("gender"));
        if (!List.of("m", "f").contains(gender)) throw new ApiProblem(400, "INVALID_GENDER", "성별은 m 또는 f 입니다.");
        Map<String, Object> look = new LinkedHashMap<>();
        Object rawLook = in.get("look");
        Map<String, Object> lookIn = rawLook instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of();
        for (String part : List.of("skin", "hair", "shirt", "pants")) {
            String c = String.valueOf(lookIn.getOrDefault(part, defaultColor(part, gender)));
            if (!COLOR.matcher(c).matches()) throw new ApiProblem(400, "INVALID_CARD", "look." + part + " 은(는) #rrggbb 색입니다.");
            look.put(part, c);
        }
        Map<String, Object> statsIn = in.get("stats") instanceof Map<?, ?> s ? (Map<String, Object>) s : Map.of();
        Map<String, Object> stats = new LinkedHashMap<>();
        for (String k : STATS) stats.put(k, number(statsIn, k, 50));
        if (!statsIn.keySet().stream().allMatch(STATS::contains)) throw new ApiProblem(400, "INVALID_CARD", "성향은 생활 · 스토리 · 게임 · 사교 · 탐험 5가지입니다.");
        List<String> likes = list(in, "likes", CONTENT, 5);
        List<String> dislikes = list(in, "dislikes", CONTENT, 5);
        if (likes.stream().anyMatch(dislikes::contains)) throw new ApiProblem(400, "CONTRADICTORY_CARD", "같은 것을 좋아하면서 싫어할 수 없습니다.");
        String casino = String.valueOf(in.getOrDefault("casino", "rarely"));
        if (!CASINO.contains(casino)) throw new ApiProblem(400, "INVALID_CARD", "카지노 성향은 never · rarely · sometimes · often 입니다.");
        int saving = number(in, "saving", 50), risk = number(in, "risk", 50), talk = number(in, "talk", 50);
        if (saving >= 80 && "often".equals(casino)) throw new ApiProblem(400, "CONTRADICTORY_CARD", "저축 성향이 아주 높으면 카지노를 자주 하지 않습니다.");
        if (risk <= 20 && "often".equals(casino)) throw new ApiProblem(400, "CONTRADICTORY_CARD", "위험을 싫어하면 카지노를 자주 하지 않습니다.");
        if (dislikes.contains("casino") && !"never".equals(casino)) throw new ApiProblem(400, "CONTRADICTORY_CARD", "카지노를 싫어하면 카지노 성향은 never 입니다.");
        List<String> spending = list(in, "spending", SPENDING, 5);
        Map<String, Object> card = new LinkedHashMap<>();
        card.put("nickname", nickname);
        card.put("gender", gender);
        card.put("look", look);
        card.put("summary", text(in, "summary", 60, true));
        card.put("speech", text(in, "speech", 40, true));
        card.put("talk", talk);
        card.put("risk", risk);
        card.put("saving", saving);
        card.put("stats", stats);
        card.put("likes", likes);
        card.put("dislikes", dislikes);
        card.put("casino", casino);
        List<String> goalTypes = AgentGoalTypes.normalize(in.get("goalTypes"), saving, casino); // 2026-11-07 목표 종류
        Map<String, Object> wishIn = in;
        if (!goalTypes.isEmpty() && (in.get("wish") == null || String.valueOf(in.get("wish")).isBlank())) {
            wishIn = new LinkedHashMap<>(in);
            wishIn.put("wish", AgentGoalTypes.of(goalTypes.get(0)).wish());
        }
        card.put("wish", text(wishIn, "wish", 40, true));
        if (!goalTypes.isEmpty()) card.put("goalTypes", goalTypes);
        AgentOptions.copyTypes(in, card); // 성격 · 말투 · 경제 성향 종류 (선택)
        card.put("firstGoal", text(in, "firstGoal", 40, false));
        card.put("spending", spending);
        // 대출 허용 (2026-11-07 터미널 2 경제 입력): 없으면 저장하지 않는다 (옛 카드는 위험 감수로 판단)
        if (in.get("loanOk") instanceof Boolean loanOk) card.put("loanOk", loanOk);
        else if (in.get("loanOk") != null) throw new ApiProblem(400, "INVALID_CARD", "loanOk 는 true · false 입니다.");
        if (in.get("quirk") != null) card.put("quirk", text(in, "quirk", 60, false));
        card.putAll(AgentIdentity.normalize(in, nickname)); // 15단계 언어 프로필
        Map<String, Object> profile = AgentProfile.normalize(in.get("profile"), dislikes, casino, saving, risk); // 15단계 행동 프로필
        if (profile != null) card.put("profile", profile);
        card.put("spot", Map.of("x", 0, "z", 0));
        return card;
    }

    static String defaultColor(String part, String gender) {
        return switch (part) {
            case "skin" -> "f".equals(gender) ? "#e8b48a" : "#f6cba6";
            case "hair" -> "f".equals(gender) ? "#6b4226" : "#3b2416";
            case "shirt" -> "f".equals(gender) ? "#ff8fa3" : "#7bc8f6";
            default -> "f".equals(gender) ? "#ffffff" : "#4a6fa5";
        };
    }
}
