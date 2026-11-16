package com.ssafy.seoulisland.agent;

import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/** Interpretation only. No game command or promise is produced by this contract. */
public final class AgentConversationIntent {
    private AgentConversationIntent() {}
    public record Meaning(String intent, String role, String activity, String state) {}
    /** Parting words only. Invitations such as "같이 가" / "가자" are follow requests, never goodbyes. A bare "안녕" stays a greeting. */
    private static final Pattern FAREWELL=Pattern.compile("(?:(?:그럼|그래|응|네|자|이제|오늘은)[,，]?\\s*)?(?:"
            + "잘\\s*가(?:요|라|렴|게|세요)?|가라|가\\s*봐(?:요)?|이제\\s*가(?:\\s*봐(?:요)?|도\\s*돼(?:요)?)?"
            + "|잘\\s*있어(?:요)?|안녕히\\s*(?:가세요|계세요|가|계셔)"
            + "|(?:다음에|나중에|이따|내일)\\s*(?:또\\s*)?(?:봐|보자|봐요|만나(?:요|자)?|얘기해(?:요)?)|또\\s*(?:봐|보자|봐요|만나(?:요|자)?)"
            + "|빠이(?:\\s*빠이)?|바이(?:\\s*바이)?|ㅂㅂ+|ㅂㅇ+|ㅃㅃ+|ㅃㅇ+|bye(?:\\s*bye)?|byebye|good\\s*bye|굿\\s*바이|see\\s*(?:you|ya)"
            + "|수고(?:했어|하세요|해)(?:요)?|대화\\s*(?:끝|끝내자|종료)|여기까지\\s*얘기하자)");
    static boolean farewell(String text,List<String> recent){
        String t=text.strip().toLowerCase(Locale.ROOT).replaceAll("[\\s.!?~ㅎㅋ^♡♥]+$","").strip();
        if(FAREWELL.matcher(t).matches() || t.matches("그럼[,，]?\\s*안녕") || endFollow(t))return true;
        if(!t.matches("그래[,，]?\\s*알았어"))return false;
        return recent.size()>=2 && !recent.getLast().matches(".*[?？]$");
    }
    static String withoutVocative(String text,String name){
        return text.replaceFirst("^\\s*@?"+Pattern.quote(name)+"(?:아|야|님)?(?=$|[\\s,!?~.:])","").replaceFirst("^[\\s,，]+","").strip();
    }
    /** "SELF" asks the resident's own name; "USER" asks the speaker's name. Other people's names stay ordinary talk. */
    static String nameQuestion(String text,boolean afterSelfName){
        String t=text.strip().toLowerCase(Locale.ROOT).replaceAll("[\\s.!?？~ㅎㅋ^]+$","").replaceAll("^(?:그럼|근데|그런데|아\\s*맞다)[,，]?\\s*","").strip();
        if(t.matches("(?:(?:너|넌|니|네|너의|당신|당신의)(?:는|은)?\\s*)?이름(?:이|은)?\\s*(?:뭐(?:야|예요|에요|니|임|지|더라|라고)?|뭔데|머야|무엇(?:인가요|이에요|이야)?|어떻게\\s*(?:돼|되세요|되니|되나요)|알려\\s*(?:줘|줄래|주세요|줄래요))(?:요)?"
                + "|(?:너|넌|당신은)\\s*누구(?:야|니|세요|예요|에요)?"))return "SELF";
        if(t.matches("(?:아니[,，]?\\s*)?내\\s*이름(?:은|이)?\\s*(?:뭐(?:야|예요|에요|지|였지|더라|게)?|뭐라고\\s*했지|알아(?:요)?|기억해(?:요)?|기억나(?:요)?)?(?:요)?"))return "USER";
        if(afterSelfName && t.matches("(?:아니(?:야|요)?[,，]?\\s*)?(?:너\\s*말고(?:\\s*(?:나|내\\s*이름))?|나\\s*말이야|내\\s*거|나는)(?:\\s*말이야)?(?:요)?"))return "USER";
        return null;
    }
    private static boolean batchim(String word){
        if(word==null || word.isEmpty())return false;
        char c=word.charAt(word.length()-1);return c>=0xAC00 && c<=0xD7A3 && (c-0xAC00)%28!=0;
    }
    static String selfName(String name,boolean polite){
        boolean b=batchim(name);
        return polite?"저는 "+name+(b?"이에요.":"예요."):"나 "+name+(b?"이야!":"야!");
    }
    static String userName(String name,boolean remembered,boolean polite){
        boolean b=batchim(name);
        if(remembered)return polite?name+(b?"이라고":"라고")+" 알려 주셨잖아요.":name+(b?"이라고":"라고")+" 했잖아!";
        return polite?name+" 님이잖아요.":"너 "+name+(b?"이잖아!":"잖아!");
    }
    /** "Come with me" in its everyday forms. Reports of someone else's words ("가자고 했어") are not requests. */
    static boolean explicitFollow(String text){
        return text.strip().replaceAll("[.!?~ㅎㅋ]+$","").strip().matches("(?:우리\\s*)?(?:나(?:를|랑|하고)?\\s*)?(?:따라\\s*와(?:\\s*(?:줘|봐|라))?|같이\\s*(?:갈래|가자|ㄱ+|가|가줄래|가요|걷자)|함께\\s*가자|가자|ㄱㄱ+|너도\\s*올래)(?:요)?");
    }
    /** Calling the resident over ("이리 와", "일로 와봐", "빨리 와") means: come here, then keep following me. A bare "와" (wow) is not a call. */
    static boolean call(String text){
        String t=text.strip().replaceAll("[.!?~ㅎㅋ]+$","").strip();
        return t.matches("(?:(?:어디야|야)[,，]?\\s*)?(?:이리|일로|글로|여기로?|이쪽으로?|빨리|얼른|어서|나한테|내\\s*쪽으로|좀)\\s*(?:와|오세요|와\\s*(?:봐|줘|줄래|라|볼래))(?:요)?|와\\s*봐(?:요)?|어디야[,，]?\\s*와(?:요)?");
    }
    /** Ending the walk together is a goodbye: the session ends and the resident leaves without an answer. */
    static boolean endFollow(String text){
        String t=text.strip().replaceAll("[.!?~ㅎㅋ]+$","").strip();
        return t.matches("(?:아니[,，]?\\s*)?(?:이제\\s*)?(?:헤어지자|그만\\s*따라\\s*와(?:라)?|그만\\s*따라오라고|따라오지\\s*마(?:라)?|따라오지\\s*말라고|따라오지\\s*말고\\s*가|같이\\s*가지\\s*말자|동행\\s*(?:취소|그만|끝)(?:해|하자|할게)?|이제\\s*가\\s*봐|그만\\s*가\\s*봐|혼자\\s*갈게|각자\\s*가자)(?:요)?");
    }
    static boolean physicalCancel(String text){
        return text.strip().replaceAll("[.!?~]+$","").matches("(?:아니[,，]?\\s*)?(?:따라오지\\s*마|가지\\s*마|같이\\s*가지\\s*말자|(?:동행|동승|운전)(?:은|을)?\\s*(?:취소|그만(?:하자)?|끝내자)|차에서\\s*내리자|내려\\s*줘|그만(?:하자)?|됐어|취소(?:해(?:줘)?)?|헤어지자|나중에\\s*봐|여기까지\\s*(?:하자|같이(?:가자)?))");
    }
    private static String rideText(String text){
        return text.strip().toLowerCase(Locale.ROOT).replaceAll("[\\s.,!?？~ㅋㅎ^♡♥ㅠㅜ]+$","").replaceAll("\\s+"," ").strip();
    }
    /** Words that only talk about a ride (past, refusal, thanks, someone else's words) are not a request. */
    private static final Pattern NOT_RIDE_REQUEST=Pattern.compile(".*(?:지\\s*마|지\\s*말|안\\s*탈|안\\s*타|못\\s*타|탔어|탔니|탔냐|탔지|탔잖|태워\\s*줘서|태워\\s*줬|태워\\s*준|라고|자고|라는|란\\s*말|뜻이야).*");
    /** The resident drives me: "태워 줘", "경복궁으로 태워 줄래", "네 차 타자", "내가 탈게". */
    private static final Pattern RIDE_USER_PASSENGER=Pattern.compile(".*(?:태워\\s*(?:줘|줄래|주라|주세요|줄\\s*수\\s*있어)|내가\\s*탈게|타도\\s*돼"
            + "|(?<!\\p{L})(?:네|너|니|너의|당신)\\s*차(?:에|를)?\\s*(?:같이\\s*|좀\\s*)?(?:타|탈래|탈게|태워)|(?:네가|너가)\\s*운전\\s*해).*");
    /** I drive and the resident gets in my car: "내 차 타", "내 차에 타", "내 차 타고 가자", "태워 줄게". */
    private static final Pattern RIDE_AGENT_PASSENGER=Pattern.compile(".*(?:(?<!\\p{L})(?:내|우리|제|나의)\\s*차(?:에|를|로|에다)?\\s*(?:같이\\s*|좀\\s*|얼른\\s*|빨리\\s*|한번\\s*|어서\\s*)?(?:타|탈래|탑승|올라타)"
            + "|태워\\s*(?:줄게|드릴게)|(?:내가|제가)\\s*운전\\s*(?:할게|해\\s*줄게)).*");
    /** A ride without saying who drives: "차 타자", "같이 타자", "드라이브 가자". */
    private static final Pattern RIDE_UNSPECIFIED=Pattern.compile("(?:.*\\s)?(?:(?:우리\\s*)?(?:같이\\s*)?차\\s*(?:에\\s*)?(?:같이\\s*)?(?:타|탈래|타러)|같이\\s*(?:차\\s*)?타(?:자|요|고|$)|드라이브\\s*(?:가자|하자|갈래|ㄱ)).*");
    /**
     * Who drives when the user asks to ride together: "agent_passenger" (the resident gets in my car), "user_passenger"
     * (the resident drives me), "unspecified", or null when the words are not a ride request. Small variations count
     * ("내 차에 타", "차 타자 ㅋㅋ", "내 차 타고 가자").
     */
    static String vehicleRole(String text){
        String t=rideText(text);
        if(t.isEmpty() || NOT_RIDE_REQUEST.matcher(t).matches())return null;
        if(RIDE_USER_PASSENGER.matcher(t).matches())return "user_passenger";
        if(RIDE_AGENT_PASSENGER.matcher(t).matches())return "agent_passenger";
        if(RIDE_UNSPECIFIED.matcher(t).matches())return "unspecified";
        return null;
    }
    static boolean explicitVehicle(String text){
        return vehicleRole(text)!=null;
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
        // Recorded game facts are never left to the model; in live samples it invented fish counts.
        if (t.matches(".*(뭐\\s*해|뭐하고|어디\\s*살|집.*어디|잔액|얼마.*있|지금.*(활동|작업)).*")
                || t.matches(".*(물고기|생선).*(몇|얼마나|잡았|낚았|있어|있니|있어요|가지고).*")
                || t.matches(".*(코인|돈|재산).*(몇|얼마|있어|있니|있어요|모았|벌었).*")
                || t.matches(".*친구.*(누구|몇|있어|있니|있어요|많아).*")
                || t.matches(".*(어디야|어디에\\s*있|어디\\s*있어|위치).*"))
            return new Meaning("UNSUPPORTED", "none", "none", "UNAVAILABLE");
        String ride = vehicleRole(raw);
        if (ride != null) return new Meaning("VEHICLE", ride, "ride", "UNAVAILABLE");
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

    /** "낚시하자" / "게임 같이 하자" accepted: the resident comes along (and joins in where the user plays). */
    static String together(String activity){
        return switch(activity==null?"":activity){
            case "fishing"->"좋아요. 같이 낚시하러 가요!";
            case "game"->"좋아요. 같이 가서 해요!";
            default->"좋아요. 같이 가요!";
        };
    }
    private static final Pattern FOOD=Pattern.compile(".*(?:먹었|먹을|먹어|밥|점심|저녁|아침|간식|배고|배불|메뉴|맛있).*");
    private static final Pattern WEATHER=Pattern.compile(".*(?:날씨|비\\s*(?:와|온|오)|눈\\s*(?:와|온|오)|더워|더운|추워|추운|덥|춥|맑|바람|햇볕|하늘).*");
    private static final Pattern WHY=Pattern.compile("(?:왜|왜요|어째서|어째서요|진짜|진짜요|정말|정말요|그래서|그래서요|그럼|그건|그건요|어디로|어디서|뭐랑|누구랑|언제)[\\s?？!~.ㅎㅋ]*");
    private static final Pattern GREET=Pattern.compile(".*(?:안녕|반가워|반갑|하이|hello|hi\\b).*");
    /**
     * A short polite reply when the model cannot answer in time (busy, offline, unusable output).
     * It never claims a game action or a recorded fact; follow-ups ("왜?") lean on the resident's own last line.
     */
    static String fallback(String body,List<String> recent,int variant){
        String t=body==null?"":body.strip().toLowerCase(Locale.ROOT);
        String mine=null;
        for(int i=recent.size()-1;i>=0;i--)if(recent.get(i).startsWith("나: ")){mine=recent.get(i).substring(3);break;}
        List<String> lines;
        if(WHY.matcher(t).matches() && mine!=null){
            if(FOOD.matcher(mine).matches())lines=List.of("배가 많이 고팠거든요. 그래서 든든한 걸 골랐어요.","요즘 그게 제일 당기더라고요.");
            else if(WEATHER.matcher(mine).matches())lines=List.of("바람이 선선해서 그렇게 느껴졌어요.","햇볕이 따뜻해서 기분이 좋아졌거든요.");
            else lines=List.of("딱히 큰 이유는 없어요. 그냥 마음이 그렇게 가더라고요.","그때 기분이 그랬어요. 지금 생각해도 좋았어요.");
        }
        else if(FOOD.matcher(t).matches())lines=List.of("아까 김밥 한 줄 먹었어요. 생각보다 든든하더라고요.","점심에 칼국수 먹었어요. 국물이 시원했어요.","붕어빵 하나 사 먹었어요. 따끈해서 좋았어요.");
        else if(WEATHER.matcher(t).matches())lines=List.of("오늘은 바람이 선선해서 걷기 좋네요.","햇볕이 따뜻해서 산책하기 딱 좋은 날이에요.");
        else if(GREET.matcher(t).matches())lines=List.of("안녕하세요! 만나서 반가워요.","반가워요. 오늘도 좋은 하루예요.");
        else if(t.matches(".*[?？]$"))lines=List.of("음, 저도 천천히 생각해 볼게요. 어떻게 생각하세요?","글쎄요, 저도 그게 궁금했어요.","좋은 질문이에요. 저는 아직 잘 모르겠어요.");
        else lines=List.of("그렇군요. 얘기 들으니까 재밌어요.","아, 그랬군요. 좀 더 얘기해 주세요.","네, 저도 그렇게 생각해요.");
        return lines.get(Math.floorMod(variant,lines.size()));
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
