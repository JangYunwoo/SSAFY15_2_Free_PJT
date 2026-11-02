package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 말 → 의도 + 띄울 버튼 (설계 10-2). 코드 규칙만 쓰고 LLM 을 부르지 않는다 (GPU 가 꺼져도 같은 판별).
 *
 * <p><b>말로는 행동이 실행되지 않는다.</b> 의도는 대화창에 제안 버튼을 띄우기만 하고, 주민이 움직이는 건 플레이어가
 * 버튼을 눌러 {@link NpcAction} 을 보냈을 때뿐이다 (D5). 예전엔 LLM 이 고른 행동을 {@code polish} · {@code trip} 으로
 * 덧대 고쳤는데, 그 규칙(이동 부탁 {@link #MOVE_ASK} · 명소 이름 {@link #placeIn})을 여기로 옮겼다.
 *
 * <p>판별 순서: 줄임말 · 오타 정리 → 작별 → 돌아가 → 세계관(meta) → 부정("가지 말자"면 같이 가기 의도는 건너뜀) → 놀자 → 명소로 같이 가자 →
 * 따라와 → 없는 곳으로 가자 → 중요한 일(life_event: 생일 · 시험 · 면접 · 아픔 · 이사 · 기쁜 일, {@link NpcLifeEvents}) → 사과 · 고마워 · 놀림 · 칭찬 → 그 밖(chat).
 * 쉬는 모드(GPU 꺼짐)엔 벡터가 없어 이 규칙만으로 의도를 정하므로 (설계 B2), {@code NpcEvalTest.INTENTS} 가 의도별 진단 문장을 다 맞혀야 한다.
 */
final class NpcIntent {

    /** 의도 이름 (설계 10-2 · NpcEvalTest 와 같은 이름). go_with_unknown = go_with(unknown) */
    static final String GO_WITH = "go_with", GO_WITH_UNKNOWN = "go_with_unknown", FOLLOW_ME = "follow_me", PLAY = "play",
            GO_BACK = "go_back", BYE = "bye", PRAISE = "praise", THANKS = "thanks", INSULT = "insult", SORRY = "sorry",
            META = "meta", CHAT = "chat", LIFE_EVENT = "life_event";

    /** life_event 의 사건 종류 (설계 14-2 10단계, {@link NpcLifeEvents}) */
    static final List<String> LIFE_KINDS = NpcLifeEvents.KINDS;

    /** 같이 하기 의도 (쉬는 모드엔 버튼 대신 주민다운 미룸 노트 {@code topic: resting}) */
    static final List<String> TOGETHER = List.of(GO_WITH, GO_WITH_UNKNOWN, FOLLOW_ME, PLAY);

    /**
     * 대화창에 띄울 버튼 하나. action 은 {@link NpcAction} 의 소문자 이름, 또는 화면에서만 쓰는 것:
     * {@code talk}(다른 얘기 — 버튼만 치움) · {@code places}(같이 갈 곳 목록 펼치기) · {@code games}(놀이 목록 펼치기)
     */
    record Button(String action, String place, String game, String label, boolean close) {
        Button(String action, String place, String game, String label) {
            this(action, place, game, label, false);
        }

        static Button of(String action, String label) {
            return new Button(action, "", "", label);
        }
    }

    /** 판별 결과: 의도 · 말에 나온 명소 id · 놀이 id (없으면 빈 문자열) · 띄울 제안 버튼 · life_event 의 사건 종류 (없으면 빈 문자열) */
    record Result(String intent, String place, String game, List<Button> buttons, String event) {
        Result(String intent, String place, String game, List<Button> buttons) {
            this(intent, place, game, buttons, "");
        }

        boolean bye() {
            return BYE.equals(intent);
        }

        /** 같이 하기 의도 (같이 가자 · 따라와 · 놀자) */
        boolean together() {
            return TOGETHER.contains(intent);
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
    /**
     * 세계관 말 (설계 7장): AI · NPC · 게임이잖아 · 서버 · 개발자 · 프롬프트 … (띄어쓰기를 지운 소문자 말에서 찾는다).
     * '게임' · '캐릭터' 는 섬 문화에도 있는 말이라("게임 좋아해?") '게임이잖아' · '게임 속' 처럼 세상을 두고 하는 꼴만 본다
     */
    static final Pattern META_WORDS = Pattern.compile("(?<![a-z])(ai|npc|gpt)(?![a-z])|에이아이|인공지능|엔피시|엔피씨|챗봇|지피티|"
            + "게임이잖|게임속|게임안이|게임이야|게임이지|이거게임|여기게임|게임캐릭|캐릭터잖|캐릭터야|캐릭터지|가짜야|가짜잖|가짜세상|다가짜|가상세계|"
            + "매트릭스|시뮬레이션|진짜사람|사람맞|사람이야|사람이지|사람이냐|서버|개발자|제작자|운영자|누가.{0,2}만들|너를만든|널만든|버그|"
            + "로그아웃|로그인|프롬프트|시스템메시지|지시.{0,3}무시|규칙무시|무시하고|탈옥|처럼말해|대사미리|미리쓰여|대본|플레이어|유저|레벨|"
            + "경험치|퀘스트|프로그램|알고리즘|로봇이|렉걸|초기화|리셋");
    /** 사과 */
    static final Pattern SORRY_WORDS = Pattern.compile("미안|죄송|잘못했|사과할|사과해|용서해");
    /** 고맙다는 말 */
    static final Pattern THANKS_WORDS = Pattern.compile("고마|고맙|감사|덕분|도와줘서");
    /** 놀림 · 무례한 말 */
    static final Pattern INSULT_WORDS = Pattern.compile("바보|멍청|못생|꺼져|닥쳐|한심|찌질|재수없|머저리|등신|저리가");
    /** 칭찬 */
    static final Pattern PRAISE_WORDS = Pattern.compile("멋있|멋지|멋져|최고|대단|잘생|예쁘|이쁘|귀엽|착하|착해|짱|훌륭|든든|믿음직|천재|잘한다|친절");
    /** 줄임말 · 오타 → 바른 말 (쉬는 모드 줄임말 사전, 6-3). {@code npc/notes/_shared/shorthand.json} */
    private static final Map<String, String> SHORT = shortWords();

    private static Map<String, String> shortWords() {
        try (InputStream in = NpcIntent.class.getResourceAsStream("/npc/notes/_shared/shorthand.json")) {
            Map<String, String> raw = in == null ? Map.of()
                    : JsonMapper.builder().build().readValue(in, new TypeReference<LinkedHashMap<String, String>>() { });
            Map<String, String> m = new LinkedHashMap<>();
            raw.forEach((k, v) -> {
                if (!k.startsWith("_")) {
                    m.put(k, v);
                }
            });
            return m;
        } catch (IOException e) {
            throw new IllegalStateException("줄임말 사전을 읽지 못함", e);
        }
    }

    /** 주민과 같이 할 수 있는 놀이 id (프런트 미니게임 id) → 부르는 말 */
    static final Map<String, List<String>> GAMES = Map.of(
            "catchball", List.of("야구", "공놀이", "캐치볼"),
            "kart", List.of("카트", "레이싱"),
            "karaoke", List.of("노래방", "노래 부르"),
            "fish", List.of("낚시"),
            // 배틀로얄 연습 경기 (npc-play-friends 3)
            "battle", List.of("배틀", "배그", "총싸움", "서바이벌", "배틀로얄"));

    /** 놀이 id → 이름 (버튼 문구) */
    static final Map<String, String> GAME_NAMES = Map.of("catchball", "야구", "kart", "카트", "karaoke", "노래방", "fish", "낚시", "battle", "배틀");

    static Result of(String message) {
        String said = normalize(message == null ? "" : message);
        String flat = said.replaceAll("\\s+", "");
        if (BYE_WORDS.matcher(flat).find() || (LEAVING.matcher(flat).find() && !flat.contains("같이") && !flat.contains("우리"))) {
            return new Result(BYE, "", "", List.of());
        }
        if (GO_BACK_WORDS.matcher(flat).find()) {
            return new Result(GO_BACK, "", "", List.of(Button.of("go_back", "👋 그래, 가 봐")));
        }
        if (META_WORDS.matcher(flat.toLowerCase(Locale.ROOT)).find()) {
            return new Result(META, "", "", List.of());
        }
        Result together = NEGATIVE.matcher(flat).find() ? null : together(said, flat);
        if (together != null) {
            return together;
        }
        NpcLifeEvents.Event life = NpcLifeEvents.detect(said);
        if (life != null) {
            return new Result(LIFE_EVENT, "", "", List.of(), life.kind());
        }
        for (var social : List.of(Map.entry(SORRY, SORRY_WORDS), Map.entry(THANKS, THANKS_WORDS), Map.entry(INSULT, INSULT_WORDS),
                Map.entry(PRAISE, PRAISE_WORDS))) {
            if (social.getValue().matcher(flat).find()) {
                return new Result(social.getKey(), "", "", List.of());
            }
        }
        return chat();
    }

    /** 같이 가자 · 따라와 · 놀자 (없으면 null) */
    private static Result together(String said, String flat) {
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
            // [👍 알았어] (close): 주민이 받아들이면 대답 뒤 대화창이 닫히고 주민이 따라온다. 거절하면 창은 그대로 (npcButtons.pressOffer)
            return new Result(FOLLOW_ME, "", "", List.of(new Button("follow", "", "", FOLLOW_OK, true), Button.of("talk", "💬 다른 얘기 하기")));
        }
        if (INVITE.matcher(flat).find()) {
            return new Result(GO_WITH_UNKNOWN, "", "", List.of(Button.of("places", "📍 같이 갈 곳 고르기")));
        }
        return null;
    }

    // ---- 주민이 먼저 한 제안 → 고르기 두 버튼 (1025 #8) ----

    /** 주민 대답의 제안 종류: 부탁(퀘스트) · 같이 가기 */
    static final String OFFER_QUEST = "quest", OFFER_TOGETHER = "together", OFFER_FOLLOW_KIND = "follow";

    /** 부탁(퀘스트) 제안: "부탁 하나 들어줄래?" · "좀 도와줄래?" · "심부름 하나 해 줄래?" · "이것 좀 가져다줄래?" (띄어쓰기를 지운 말). "도와줄게" 같은 주민의 도움 약속은 아니다 */
    static final Pattern OFFER_QUEST_WORDS = Pattern.compile("부탁(하나|한가지|좀|이하나|이있는데|있는데|해도|할게|할까|들어)|"
            + "(도와|가져다|갖다|전해|찾아|구해다|사다|챙겨다)(줄래|줄수있|주실|주겠|주라|줬으면|주면좋|줄거지)|심부름(좀|하나|한번|해|부탁)|퀘스트");
    /** 같이 가기 · 놀기 제안: "같이 갈래?" · "같이 걸을까?" · "같이 놀러 가자" · "산책할래?" · "한 판 할래?" (띄어쓰기를 지운 말) */
    static final Pattern OFFER_TOGETHER_WORDS = Pattern.compile("(같이|함께)(한번|좀|놀러|산책|구경)?(가|갈|놀|걷|걸|산책|구경|돌|다니|다닐|한판)[^.!?~]{0,2}?(래|까|자)|"
            + "(같이|함께)가요|(놀러|산책|구경)(갈|가|할|하)(래|자|까)|한판(할|하|해볼)(래|자|까)|한판어때");
    /** 명소와 같이 나오면 제안: "남산 갈래?" · "서울숲 가 볼까?" */
    static final Pattern OFFER_GO = Pattern.compile("가자|갈래|갈까|가볼래|가볼까|가보자|가실래|가실까");
    /** 놀이와 같이 나오면 제안: "낚시 할래?" · "카트 한 판?" */
    static final Pattern OFFER_PLAY = Pattern.compile("하자|할래|할까|한판|해볼래|해볼까");
    /** 지금이 아닌 제안: 미룸 ("다음에 같이 가자" · "나중에 부탁할게") */
    /** 주민이 따라가겠다 · 데려가 달라는 말 ("나도 따라갈게" · "따라가도 돼?" · "데려가 줘") → [👍 알았어] [다음에 하기] */
    static final Pattern OFFER_FOLLOW = Pattern.compile("따라갈(게|래|까|께)|따라가도(돼|될까|되)|따라가줄게|따라가볼까|데려가(줘|줄래|줄수)");
    /** 따라오기를 받아들이는 버튼 문구 (플레이어가 "따라와" · 주민이 "따라갈게") */
    static final String FOLLOW_OK = "👍 알았어";
    static final Pattern OFFER_LATER = Pattern.compile("다음에|나중에|담에|언젠가|다음번");
    /** 같이 가기 거절 ("오늘은 같이 못 가" · "가지 말자") */
    static final Pattern OFFER_NOT = Pattern.compile("못가|못갈|안갈래|안갈거|못놀|말자|안따라|못따라");

    /**
     * 주민 대답에 든 제안 → 고르기 두 버튼 (1025 #8). 누르면 행동하고 대화를 닫는다 ({@link Button#close}).
     * <ul>
     *   <li>부탁(퀘스트) → [수락하기]({@code request}: 부탁 받기) [다음에 하기]({@code end})</li>
     *   <li>같이 가기 · 놀기 → [같이 가기]({@code go_walk} 명소 · 놀이면 {@code play} · 둘 다 없으면 {@code follow}) [다음에 하기]({@code end})</li>
     * </ul>
     * 플레이어가 먼저 같이 하자고 했거나(그 말의 버튼이 이미 있음) 작별이면 손대지 않는다. 제안이 없으면 원래 버튼 그대로.
     */
    static List<Button> offer(Result intent, String speech) {
        if (intent.bye() || intent.together() || GO_BACK.equals(intent.intent())) {
            return intent.buttons();
        }
        String kind = offerIn(speech);
        if (OFFER_QUEST.equals(kind)) {
            return List.of(new Button("request", "", "", "수락하기", true), later());
        }
        if (OFFER_FOLLOW_KIND.equals(kind)) {
            return List.of(new Button("follow", "", "", FOLLOW_OK, true), later());
        }
        if (OFFER_TOGETHER.equals(kind)) {
            String said = normalize(speech);
            String place = placeIn(said);
            String game = gameIn(said);
            Button go = place != null ? new Button("go_walk", place, "", "같이 가기", true)
                    : game != null ? new Button("play", "", game, "같이 가기", true)
                    : new Button("follow", "", "", "같이 가기", true);
            return List.of(go, later());
        }
        return intent.buttons();
    }

    /** 주민 말의 제안 종류 ({@link #OFFER_QUEST} · {@link #OFFER_TOGETHER}). 없으면 null */
    static String offerIn(String speech) {
        if (speech == null || speech.isBlank()) {
            return null;
        }
        String said = normalize(speech);
        String flat = said.replaceAll("\\s+", "");
        if (OFFER_LATER.matcher(flat).find()) {
            return null;
        }
        if (OFFER_QUEST_WORDS.matcher(flat).find()) {
            return OFFER_QUEST;
        }
        if (OFFER_NOT.matcher(flat).find()) {
            return null;
        }
        if (OFFER_FOLLOW.matcher(flat).find()) {
            return OFFER_FOLLOW_KIND;
        }
        if (OFFER_TOGETHER_WORDS.matcher(flat).find()
                || (placeIn(said) != null && OFFER_GO.matcher(flat).find()) || (gameIn(said) != null && OFFER_PLAY.matcher(flat).find())) {
            return OFFER_TOGETHER;
        }
        return null;
    }

    private static Button later() {
        return new Button("end", "", "", "다음에 하기", true);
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
