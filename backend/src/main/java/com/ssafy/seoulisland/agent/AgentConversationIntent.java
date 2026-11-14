package com.ssafy.seoulisland.agent;

import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/** Interpretation only. No game command or promise is produced by this contract. */
public final class AgentConversationIntent {
    private AgentConversationIntent() {}
    public record Meaning(String intent, String role, String activity, String state) {}
    static boolean farewell(String text,List<String> recent){
        String t=text.strip().replaceAll("[.!?~]+$","").strip();
        if(t.matches("(?:잘\\s*가(?:요)?|다음에\\s*(?:봐|보자|봐요)|나중에\\s*봐(?:요)?|이제\\s*가도\\s*돼(?:요)?|대화\\s*(?:끝|끝내자|종료)|그럼\\s*(?:잘\\s*가|안녕))"))return true;
        if(!t.matches("그래[,，]?\\s*알았어"))return false;
        return recent.size()>=2 && !recent.getLast().matches(".*[?？]$");
    }
    static boolean explicitFollow(String text){
        return text.strip().replaceAll("[.!?~]+$","").matches("(?:나(?:를|랑)?\\s*)?(?:따라와(?:줘)?|같이\\s*(?:갈래|가자|ㄱ|가|가줄래)|너도\\s*올래)(?:요)?");
    }
    static boolean physicalCancel(String text){
        return text.strip().replaceAll("[.!?~]+$","").matches("(?:아니[,，]?\\s*)?(?:따라오지\\s*마|가지\\s*마|같이\\s*가지\\s*말자|(?:동행|동승|운전)(?:은|을)?\\s*(?:취소|그만(?:하자)?|끝내자)|차에서\\s*내리자|내려\\s*줘|그만(?:하자)?|됐어|취소(?:해(?:줘)?)?|헤어지자|나중에\\s*봐|여기까지\\s*(?:하자|같이(?:가자)?))");
    }
    static boolean explicitVehicle(String text){
        return text.strip().replaceAll("[.!?~]+$","").matches("(?:(?:[\\p{L}\\p{N} ]{1,30}?)(?:으로|로|까지)\\s*)?(?:나(?:를|도)?\\s*)?(?:좀\\s*)?(?:태워\\s*줘|태워\\s*줄래|내가\\s*탈게|타도\\s*돼)|(?:내\\s*차\\s*타(?:자)?|태워\\s*줄게|같이\\s*타(?:자)?)");
    }
    static String vehicleRoleAnswer(String text){
        String t=text.strip().replaceAll("[.!?~]+$","");
        if(t.matches("(?:네가|너가|너)(?:\\s*운전(?:해|해줘|할래))?"))return "user_passenger";
        if(t.matches("내가(?:\\s*운전(?:할게|해|해줄게))?"))return "agent_passenger";
        return null;
    }
    static String vehicleDestination(String text){
        var m=Pattern.compile("^([\\p{L}\\p{N} ]{1,30}?)(?:으로|로|까지)\\s*(?:나(?:를|도)?\\s*)?(?:좀\\s*)?태워\\s*(?:줘|줄래)[.!?~]*$").matcher(text.strip());
        return m.matches()?m.group(1).strip():text;
    }
    public static Meaning of(String raw) {
        String t = raw.strip().toLowerCase(Locale.ROOT).replaceAll("[!?.,~]", " ").replaceAll("\\s+", " ");
        if (physicalCancel(raw) || t.matches(".*(하지\\s*마|가지\\s*마|타지\\s*마|따라오지\\s*마|말자|그만|됐어|취소|헤어지자|여기까지\\s*(하자|같이)|나중에\\s*봐).*"))
            return new Meaning("CANCEL", "none", "none", "UNDERSTOOD");
        if (t.matches(".*(뭐\\s*해|뭐하고|어디\\s*살|집.*어디|잔액|얼마.*있|지금.*(활동|작업)).*"))
            return new Meaning("UNSUPPORTED", "none", "none", "UNAVAILABLE");
        if (t.matches(".*(태워\\s*(?:줘|줄래|줄게)|같이\\s*타|차\\s*타|내가\\s*탈|타도\\s*돼).*"))
            return new Meaning("VEHICLE", t.matches(".*(태워\\s*(?:줘|줄래)|내가\\s*탈|타도\\s*돼).*" ) ? "user_passenger"
                    : t.matches(".*(태워\\s*줄게|내\\s*차\\s*타).*" ) ? "agent_passenger" : "unspecified", "ride", "UNAVAILABLE");
        if (t.matches(".*(낚시|물고기\\s*잡으러).*(하자|갈래|가자|같이|ㄱ).*" ) || t.matches(".*같이.*낚시.*"))
            return new Meaning("ACTIVITY", "companion", "fishing", "UNAVAILABLE");
        if (t.matches(".*(집|빌딩|공원|광장|역)(으로|로|에)?\\s*(가자|가줘|가 줘|갈래).*"))
            return new Meaning("DESTINATION", "companion", "travel", "UNAVAILABLE");
        if (t.matches(".*(따라와|따라와줘|같이\\s*(갈래|가자|ㄱ|가\\b)|너도\\s*올래).*"))
            return new Meaning("FOLLOW", "companion", "follow", "UNAVAILABLE");
        if (t.matches(".*(같이.*(게임|축구)|(게임|축구).*(같이|하자|할래)).*"))
            return new Meaning("ACTIVITY", "companion", "game", "UNAVAILABLE");
        if (t.matches(".*(안녕|반가워|하이|hello).*")) return new Meaning("GREETING", "none", "none", "UNDERSTOOD");
        return new Meaning("CHAT", "none", "none", "UNDERSTOOD");
    }

    /** Only a leading vocative counts; references such as 'X가 말했다' do not call X. */
    public static boolean addressed(String text, String name) {
        if (name == null || name.isBlank()) return false;
        return Pattern.compile("^\\s*@?" + Pattern.quote(name) + "(?:아|야|님)?(?=$|[\\s,!?~.:])").matcher(text).find();
    }

    public static boolean mentions(String text, String name) {
        return Pattern.compile("(?<![\\p{L}\\p{N}])@?" + Pattern.quote(name)
                + "(?:아|야|님)?(?=$|[\\s,!?~.:])").matcher(text).find();
    }

    public static String prepared(Meaning m, boolean polite, int variant) {
        List<String> lines;
        if (m.intent().equals("CANCEL")) lines = polite ? List.of("알겠어요. 그 얘기는 여기까지 할게요.", "네, 더 권하지 않을게요.")
                : List.of("알겠어. 그 얘기는 여기까지 하자.", "응, 더 권하지 않을게.");
        else if (m.intent().equals("UNSUPPORTED")) lines = polite ? List.of("그건 지금 정확히 답하기 어려워요.", "지금 확인된 내용으로는 답하기 어려워요.") : List.of("그건 지금 정확히 답하기 어려워.", "지금 확인된 내용으로는 답하기 어려워.");
        else if (m.state().equals("UNAVAILABLE")) lines = polite ? List.of("지금은 함께 움직이기 어려워요. 여기서 얘기해요.", "지금은 같이 참여할 수 없어요.", "지금은 그 제안에 함께하기 어려워요.")
                : List.of("지금은 함께 움직이기 어려워. 여기서 얘기하자.", "지금은 같이 참여할 수 없어.", "지금은 그 제안에 함께하기 어려워.");
        else lines = polite ? List.of("안녕하세요. 무슨 얘기 할까요?", "반가워요. 듣고 있어요.", "네, 편하게 말해 주세요.")
                : List.of("안녕. 무슨 얘기 할까?", "반가워. 듣고 있어.", "응, 편하게 얘기해.");
        return lines.get(Math.floorMod(variant, lines.size()));
    }
}
