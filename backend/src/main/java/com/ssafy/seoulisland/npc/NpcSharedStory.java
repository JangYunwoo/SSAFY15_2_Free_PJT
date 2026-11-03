package com.ssafy.seoulisland.npc;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/** S10 light-story classifier. It returns only server-owned allow-list tokens, never player prose. */
final class NpcSharedStory {

    record Found(String topic, String subject) { }

    private static final Map<String, List<String>> WORDS = new LinkedHashMap<>();
    static {
        WORDS.put("hobby", List.of("낚시", "독서", "요리", "사진", "달리기", "그림", "춤", "노래", "캠핑"));
        WORDS.put("food", List.of("떡볶이", "김밥", "라면", "치킨", "피자", "국밥", "냉면", "비빔밥"));
        WORDS.put("music", List.of("재즈", "클래식", "힙합", "발라드", "록", "케이팝"));
        WORDS.put("place", List.of("경복궁", "남산", "한강", "홍대", "노량진", "잠실"));
        WORDS.put("play", List.of("카트", "낚시", "축구", "야구", "농구", "오리배"));
        WORDS.put("record", List.of("우승", "1등", "연승", "완주"));
    }

    private static final Pattern PRIVATE = Pattern.compile(
            "건강|아프|병원|약|연애|남자친구|여자친구|가족|부모|형제|학교|직장|회사|사는\\s*곳|주소|집이\\s*어디|돈|빚|고민|비밀|험담");
    private static final Pattern LIGHT_CUE = Pattern.compile("좋아|취미|즐겨|자주|기록|우승|1등|연승|완주");
    private static final Pattern YES = Pattern.compile("^(응|어|그래|좋아|네|예|돼|괜찮아|말해도\\s*돼|허락할게)[!. ]*$");
    private static final Pattern NO = Pattern.compile("^(아니|안\\s*돼|싫어|말하지\\s*마|비밀|안돼요|아니요)[!. ]*$");

    static Found find(String message) {
        String said = normalize(message);
        if (said.isBlank() || privateQuestion(said) || !LIGHT_CUE.matcher(said).find()) return null;
        for (Map.Entry<String, List<String>> group : WORDS.entrySet()) {
            for (String word : group.getValue()) {
                if (said.contains(word)) return new Found(group.getKey(), word);
            }
        }
        return null;
    }

    static boolean privateQuestion(String message) {
        return PRIVATE.matcher(normalize(message)).find();
    }

    static boolean yes(String message) { return YES.matcher(normalize(message)).matches(); }
    static boolean no(String message) { return NO.matcher(normalize(message)).matches(); }

    static String label(String topic) {
        return switch (topic) {
            case "hobby" -> "취미"; case "food" -> "좋아하는 음식"; case "music" -> "좋아하는 음악";
            case "place" -> "좋아하는 장소"; case "play" -> "좋아하는 놀이"; default -> "게임 기록";
        };
    }

    private static String normalize(String message) {
        return message == null ? "" : message.strip().replaceAll("\\s+", " ");
    }

    private NpcSharedStory() { }
}
