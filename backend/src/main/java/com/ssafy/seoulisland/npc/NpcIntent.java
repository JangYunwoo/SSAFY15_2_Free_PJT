package com.ssafy.seoulisland.npc;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * 말 → 의도 + 띄울 버튼 (설계 10-2). 코드 규칙만 쓰고 LLM 을 부르지 않는다 (GPU 가 꺼져도 같은 판별).
 *
 * <p><b>말로는 행동이 실행되지 않는다.</b> 의도는 대화창에 제안 버튼을 띄우기만 하고, 주민이 움직이는 건 플레이어가
 * 버튼을 눌러 {@link NpcAction} 을 보냈을 때뿐이다 (D5). 예전엔 LLM 이 고른 행동을 {@code polish} · {@code trip} 으로
 * 덧대 고쳤는데, 그 규칙(이동 부탁 {@link #MOVE_ASK} · 명소 이름 {@link #placeIn})을 여기로 옮겼다.
 *
 * <p>판별 순서: 줄임말 · 오타 정리 → 작별 → 돌아가 → 부정("가지 말자") → 놀자 → 명소로 같이 가자 → 따라와 → 없는 곳으로 가자 → 그 밖(chat).
 * {@code NpcEvalTest.INTENTS} 가 의도별 진단 문장을 맞히는지 본다.
 */
final class NpcIntent {

    /** 의도 이름 (설계 10-2 · NpcEvalTest 와 같은 이름). go_with_unknown = go_with(unknown) */
    static final String GO_WITH = "go_with", GO_WITH_UNKNOWN = "go_with_unknown", FOLLOW_ME = "follow_me", PLAY = "play",
            GO_BACK = "go_back", BYE = "bye", CHAT = "chat";

    /**
     * 대화창에 띄울 버튼 하나. action 은 {@link NpcAction} 의 소문자 이름, 또는 화면에서만 쓰는 것:
     * {@code talk}(다른 얘기 — 버튼만 치움) · {@code places}(같이 갈 곳 목록 펼치기) · {@code games}(놀이 목록 펼치기)
     */
    record Button(String action, String place, String game, String label) {
        static Button of(String action, String label) {
            return new Button(action, "", "", label);
        }
    }

    /** 판별 결과: 의도 · 말에 나온 명소 id · 놀이 id (없으면 빈 문자열) · 띄울 제안 버튼 */
    record Result(String intent, String place, String game, List<Button> buttons) {
        boolean bye() {
            return BYE.equals(intent);
        }
    }

    /** 같이 가자 · 따라와 같은 부탁 (명소 이름과 같이 나오면 go_with) */
    static final Pattern MOVE_ASK = Pattern.compile("가자|갈래|갈까|가\\s?볼|가\\s?보|가\\s?봐|가고\\s?싶|가요|가실|가\\s?줘|놀러|따라|데려|안내|걷자|구경|앞장");
    /** 명소가 없을 때 '같이 가자'로 볼 말 ("어디 가요?"는 주민에게 어디 가냐고 묻는 말이라 뺀다) */
    static final Pattern INVITE = Pattern.compile("가자|갈래|갈까|가볼래|가보자|가볼까|놀러|같이가|가실래|가고싶");
    /** 작별 (띄어쓰기를 지운 말에서 찾는다) */
    static final Pattern BYE_WORDS = Pattern.compile("잘있어|잘있어요|잘가|다음에봐|다음에보자|나중에봐|또봐|또보자|안녕히|이만갈게|ㅂㅂ|ㅃㅃ|바이바이|빠이");
    /** "나 이제 갈게" · "가야 돼" — '같이 · 우리'가 있으면 같이 가자는 말이라 작별이 아니다 */
    static final Pattern LEAVING = Pattern.compile("갈게|가볼게|가야(돼|되|겠|해|지)|가봐야");
    /** 주민에게 제자리 · 일로 돌아가라는 말 */
    static final Pattern GO_BACK_WORDS = Pattern.compile("일하러가|돌아가|자리로가|자리로돌아|들어가봐|가봐도돼|가도돼");
    /** 가지 말자 · 안 갈래 (같이 가자는 말이 아님) */
    static final Pattern NEGATIVE = Pattern.compile("말자|가지마|안가|안갈|못가|싫어");
    /** 따라와 · 데려가 · 같이 걷자 */
    static final Pattern FOLLOW_WORDS = Pattern.compile("따라와|따라오|데려가|같이걷|같이다니|함께걷|산책하자");
    /** 놀자는 말 (놀이 이름과 같이 나와야 play) */
    static final Pattern PLAY_WORDS = Pattern.compile("하자|할래|할까|놀자|한판|해볼래|하러");
    /** 줄임말 · 오타 → 바른 말 (쉬는 모드 줄임말 사전의 시작, 6-3) */
    private static final Map<String, String> SHORT = shortWords();

    private static Map<String, String> shortWords() {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("ㄱㄱ", " 가자");
        m.put("고고", " 가자");
        m.put("가쟈", "가자");
        m.put("가쨔", "가자");
        m.put("갈랭", "갈래");
        return m;
    }

    /** 주민과 같이 할 수 있는 놀이 id (프런트 미니게임 id) → 부르는 말 */
    static final Map<String, List<String>> GAMES = Map.of(
            "catchball", List.of("야구", "공놀이", "캐치볼"),
            "kart", List.of("카트", "레이싱"),
            "karaoke", List.of("노래방", "노래 부르"),
            "fish", List.of("낚시"));

    /** 놀이 id → 이름 (버튼 문구) */
    static final Map<String, String> GAME_NAMES = Map.of("catchball", "야구", "kart", "카트", "karaoke", "노래방", "fish", "낚시");

    static Result of(String message) {
        String said = normalize(message == null ? "" : message);
        String flat = said.replaceAll("\\s+", "");
        if (BYE_WORDS.matcher(flat).find() || (LEAVING.matcher(flat).find() && !flat.contains("같이") && !flat.contains("우리"))) {
            return new Result(BYE, "", "", List.of());
        }
        if (GO_BACK_WORDS.matcher(flat).find()) {
            return new Result(GO_BACK, "", "", List.of(Button.of("go_back", "👋 그래, 가 봐")));
        }
        if (NEGATIVE.matcher(flat).find()) {
            return chat();
        }
        String game = gameIn(said);
        if (game != null && PLAY_WORDS.matcher(flat).find()) {
            return new Result(PLAY, "", game, List.of(new Button("play", "", game, "🎮 같이 " + GAME_NAMES.get(game) + " 하기"),
                    Button.of("talk", "💬 다음에")));
        }
        String place = placeIn(said);
        if (place != null && MOVE_ASK.matcher(said).find()) {
            return new Result(GO_WITH, place, "", List.of(new Button("go_walk", place, "", "🚶 걸어서 같이 가기"),
                    new Button("go_ride", place, "", "🚗 내 차 타고 가기"), Button.of("talk", "💬 다른 얘기 하기")));
        }
        if (FOLLOW_WORDS.matcher(flat).find()) {
            return new Result(FOLLOW_ME, "", "", List.of(Button.of("follow", "👣 따라와 줘"), Button.of("talk", "💬 다른 얘기 하기")));
        }
        if (INVITE.matcher(flat).find()) {
            return new Result(GO_WITH_UNKNOWN, "", "", List.of(Button.of("places", "📍 같이 갈 곳 고르기")));
        }
        return chat();
    }

    private static Result chat() {
        return new Result(CHAT, "", "", List.of());
    }

    /** 줄임말 · 오타를 바른 말로 ("서울숲 ㄱㄱ" → "서울숲  가자") */
    static String normalize(String message) {
        String s = message;
        for (var e : SHORT.entrySet()) {
            s = s.replace(e.getKey(), e.getValue());
        }
        return s;
    }

    /** 말에 나온 명소 id (부르는 말이 가장 긴 것부터 — "동대문디자인플라자"가 "동대문"보다 먼저). 없으면 null */
    static String placeIn(String message) {
        String best = null;
        int longest = 0;
        for (var e : NpcPersonas.PLACE_WORDS.entrySet()) {
            for (String word : e.getValue()) {
                if (message.contains(word) && word.length() > longest) {
                    best = e.getKey();
                    longest = word.length();
                }
            }
        }
        return best;
    }

    /** 말에 나온 놀이 id. 없으면 null */
    static String gameIn(String message) {
        List<String> found = new ArrayList<>();
        GAMES.forEach((id, words) -> {
            if (words.stream().anyMatch(message::contains)) {
                found.add(id);
            }
        });
        return found.isEmpty() ? null : found.getFirst();
    }

    private NpcIntent() {
    }
}
