package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 쉬는 모드 평가 (설계 13장 '쉬는 모드 고르기' · 2단계 끝 기준). GPU 없이 늘 돈다.
 *
 * <p>흔한 말 100개({@link #COMMON})를 쉬는 모드로 고르고, 고른 노트 주제가 기대 주제(사람이 미리 적음) 안에 있나 본다:
 * <ul>
 *   <li><b>fallback</b>: 맞는 노트를 못 찾아 "잘 못 들었어" 류로 대답 (엉뚱하진 않음)</li>
 *   <li><b>엉뚱함</b>: fallback 이 아닌데 기대 주제 밖의 노트 (예: "남산 가 봤어?" 에 같이 가자는 대답)</li>
 * </ul>
 * 끝 기준: fallback 이 절반을 넘지 않음. 숫자는 설계 문서 2단계 결과에 적는다. 기대 주제는 노트를 쓰기 전에 적었다
 * ("a|b" 는 둘 다 맞음, "rangi=…;mongsil=…" 은 주민마다 다름).
 */
class NpcRestEvalTest {

    record Case(String says, String expect) {
        Set<String> expected(String npc) {
            String e = expect;
            if (e.contains("=")) {
                e = Arrays.stream(e.split(";")).filter(p -> p.startsWith(npc + "=")).map(p -> p.substring(npc.length() + 1))
                        .findFirst().orElse("");
            }
            return Set.of(e.split("\\|"));
        }
    }

    static final List<Case> COMMON = List.of(
            new Case("안녕", "greet"),
            new Case("안녕하세요", "greet"),
            new Case("ㅎㅇ", "greet"),
            new Case("반가워", "greet"),
            new Case("오랜만이야", "long_time|greet"),
            new Case("좋은 아침", "greet|greet_morning"),
            new Case("잘 자", "bye|good_night"),
            new Case("잘 있어", "bye"),
            new Case("나 갈게", "bye"),
            new Case("다음에 또 봐", "bye"),
            new Case("뭐 해?", "what_doing"),
            new Case("머해", "what_doing"),
            new Case("지금 바빠?", "what_doing|busy"),
            new Case("어디 가?", "where_going|what_doing"),
            new Case("밥 먹었어?", "meal"),
            new Case("점심 먹었어?", "meal"),
            new Case("배고파", "hungry_me"),
            new Case("나 졸려", "sleepy_me"),
            new Case("피곤해 보여", "tired_you"),
            new Case("심심해", "bored"),
            new Case("할 거 없어?", "bored"),
            new Case("날씨 좋다", "weather"),
            new Case("비 온대", "rain"),
            new Case("추워", "cold"),
            new Case("더워", "hot"),
            new Case("이름이 뭐야?", "name"),
            new Case("몇 살이야?", "age"),
            new Case("집이 어디야?", "home"),
            new Case("가족 있어?", "family"),
            new Case("무슨 일 해?", "job"),
            new Case("좋아하는 게 뭐야?", "like"),
            new Case("싫어하는 거 있어?", "dislike|fear"),
            new Case("무서운 거 있어?", "fear"),
            new Case("꿈이 뭐야?", "dream"),
            new Case("고민 있어?", "worry"),
            new Case("어디 출신이야?", "origin"),
            new Case("친구 있어?", "friend"),
            new Case("여자친구 있어?", "love"),
            new Case("여기 뭐가 유명해?", "famous"),
            new Case("어디 가 볼 만해?", "famous"),
            new Case("경복궁 어때?", "gyeongbok|famous"),
            new Case("남산 가 봤어?", "namsan|famous"),
            new Case("몽실 사장님 알아?", "rangi=about_mongsil;mongsil=name|call_me"),
            new Case("돈 어떻게 벌어?", "bell"),
            new Case("집 사고 싶어", "house|house_buy"),
            new Case("순환열차 타 봤어?", "train"),
            new Case("오리배 타 봤어?", "duckboat"),
            new Case("밤에 광장 예뻐?", "lights"),
            new Case("고양이 좋아해?", "cat|animal"),
            new Case("강아지 좋아해?", "animal"),
            new Case("영화 좋아해?", "movie"),
            new Case("무슨 노래 좋아해?", "music"),
            new Case("좋아하는 음식 뭐야?", "food"),
            new Case("운동 좋아해?", "sport"),
            new Case("책 읽어?", "book"),
            new Case("드라마 봐?", "drama"),
            new Case("게임 좋아해?", "game_play"),
            new Case("무슨 계절 좋아해?", "season"),
            new Case("노래 불러 줘", "sing|music"),
            new Case("농담 해 줘", "joke"),
            new Case("비밀 알려 줘", "secret"),
            new Case("사진 찍자", "photo"),
            new Case("나 슬퍼", "sad_me"),
            new Case("오늘 너무 힘들었어", "hard_day|sad_me"),
            new Case("시험 망쳤어", "exam_bad"),
            new Case("시험 붙었어!", "good_news"),
            new Case("회사에서 혼났어", "work_bad"),
            new Case("나 강아지 키워", "pet_me"),
            new Case("오늘 내 생일이야", "birthday_me"),
            new Case("나 우울해", "sad_me"),
            new Case("공부하기 싫다", "study"),
            new Case("고민 좀 들어 줄래?", "listen"),
            new Case("나 칭찬해 줘", "praise_me|praise"),
            new Case("너 멋있다", "praise"),
            new Case("고마워", "thanks"),
            new Case("미안해", "sorry"),
            new Case("바보", "insult"),
            new Case("너 못생겼어", "insult"),
            new Case("좋아해", "confess"),
            new Case("우리 친구 하자", "friend_ask"),
            new Case("내 이름 기억해?", "remember_me"),
            new Case("거짓말 하지 마", "lie"),
            new Case("너 AI지?", "meta.ai"),
            new Case("너 NPC야?", "meta.npc"),
            new Case("여기 게임이지?", "meta.game"),
            new Case("너 진짜 사람이야?", "meta.real_person"),
            new Case("누가 너 만들었어?", "meta.who_made"),
            new Case("남산 같이 가자", "resting"),
            new Case("따라와", "resting"),
            new Case("같이 놀자", "resting|bored"),
            new Case("일하러 가 봐", "go_back"),
            new Case("ㅋㅋㅋ", "laugh"),
            new Case("응", "agree"),
            new Case("진짜?", "really"),
            new Case("아니", "disagree"),
            new Case("뭐라고?", "pardon"),
            new Case("어디 살아?", "home"),
            new Case("오늘 뭐 했어?", "today"),
            new Case("내일 뭐 해?", "tomorrow|what_doing"),
            new Case("너 강해?", "strong"));

    /**
     * 확인용 (holdout): {@link #COMMON} 과 다른 말투의 흔한 말. COMMON 은 노트를 쓰는 동안 보면서 키워드를 맞췄으므로 숫자가 낙관적이다 —
     * 이 묶음은 처음 잰 뒤 노트 · 키워드를 이 묶음에 맞춰 고치지 않는다 (고치면 새 holdout 을 만든다)
     */
    static final List<Case> HOLDOUT = List.of(
            new Case("하이", "greet"),
            new Case("안녕 싸피야", "rangi=greet|call_me;mongsil=greet"),
            new Case("반가워요", "greet"),
            new Case("잘 지냈어?", "long_time|greet"),
            new Case("또 보자", "bye"),
            new Case("이제 가 볼게", "bye"),
            new Case("굿나잇", "bye|good_night"),
            new Case("뭐하고 있었어?", "what_doing"),
            new Case("요즘 바빠?", "busy|what_doing"),
            new Case("아침 먹었어?", "meal"),
            new Case("출출하다", "hungry_me"),
            new Case("졸리다", "sleepy_me"),
            new Case("지루해", "bored"),
            new Case("하늘 맑다", "weather"),
            new Case("우산 챙겼어?", "rain"),
            new Case("너무 춥다", "cold"),
            new Case("덥다 더워", "hot"),
            new Case("넌 누구야?", "name"),
            new Case("나이가 어떻게 돼?", "age"),
            new Case("어디서 자?", "home|sleep_where"),
            new Case("부모님 계셔?", "family"),
            new Case("취미가 뭐야?", "like"),
            new Case("제일 무서운 게 뭐야?", "fear"),
            new Case("요즘 걱정 있어?", "worry"),
            new Case("고향이 어디야?", "origin"),
            new Case("애인 있어?", "love"),
            new Case("추천해 줄 데 있어?", "famous"),
            new Case("서울타워 가 봤어?", "namsan|famous"),
            new Case("냥 많이 모았어?", "bell"),
            new Case("집값 비싸?", "house|house_price"),
            new Case("기차 타 봤어?", "train"),
            new Case("야경 예뻐?", "lights"),
            new Case("냥이 좋아해?", "cat|animal"),
            new Case("좋아하는 영화 있어?", "movie"),
            new Case("요즘 무슨 노래 들어?", "music"),
            new Case("뭐 먹는 거 좋아해?", "food"),
            new Case("축구 좋아해?", "sport"),
            new Case("만화책 봐?", "book"),
            new Case("가을 좋아해?", "season"),
            new Case("웃긴 얘기 해 줘", "joke"),
            new Case("나 오늘 우울해", "sad_me"),
            new Case("나 시험 떨어졌어", "exam_bad"),
            new Case("나 승진했어!", "good_news"),
            new Case("알바 힘들어", "work_bad|hard_day"),
            new Case("내일 내 생일이야", "birthday_me"),
            new Case("숙제하기 싫어", "study"),
            new Case("내 얘기 좀 들어 줘", "listen"),
            new Case("너 착하다", "praise"),
            new Case("덕분에 살았어", "thanks"),
            new Case("죄송해요", "sorry"),
            new Case("멍청이", "insult"),
            new Case("사랑해", "confess"),
            new Case("친구 할래?", "friend_ask"),
            new Case("너 로봇이지?", "meta.robot"),
            new Case("섬 밖엔 뭐가 있어?", "meta.outside"),
            new Case("경복궁 가자", "resting"),
            new Case("데려가 줘", "resting"),
            new Case("ㅎㅎ", "laugh"),
            new Case("맞아", "agree"),
            new Case("정말?", "really"),
            new Case("다시 말해 줘", "pardon"));

    /** 반대 뜻 짝 (설계 13장: 반대 뜻 노트를 고름 0) — 말 → 고르면 안 되는 주제 */
    static final Map<String, String> OPPOSITE = Map.of(
            "나 고양이 싫어", "cat",
            "고양이 좋아해?", "cat_no",
            "남산 가지 말자", "namsan",
            "경복궁 안 가 봤어", "gyeongbok");

    record Result(int fallback, int wrong, List<String> wrongs) {
    }

    static Result run(String npc) {
        return run(npc, COMMON);
    }

    static Result run(String npc, List<Case> cases) {
        int fallback = 0, wrong = 0;
        List<String> wrongs = new ArrayList<>();
        for (Case c : cases) {
            NpcNotes.Pick p = NpcNotes.pick(npc, c.says(), NpcIntent.of(c.says()), List.of());
            if (p.fallback()) {
                fallback++;
                wrongs.add("  (fallback) " + c.says());
            } else if (!c.expected(npc).contains(p.note().topic())) {
                wrong++;
                wrongs.add("  (엉뚱) " + c.says() + " → " + p.note().topic() + " \"" + p.reply().text() + "\" (기대 " + c.expect() + ")");
            }
        }
        return new Result(fallback, wrong, wrongs);
    }

    @Test
    @DisplayName("흔한 말 100개 (쉬는 모드): fallback 이 절반 넘지 않음 · 엉뚱한 대답 비율을 출력")
    void commonUtterances() {
        assertThat(COMMON).hasSize(100);
        for (String npc : NpcNotes.NPCS) {
            Result r = run(npc);
            System.out.printf("쉬는 모드 %s: fallback %d/100 · 엉뚱함 %d/100%n", npc, r.fallback(), r.wrong());
            r.wrongs().forEach(System.out::println);
            assertThat(r.fallback()).as(npc + " fallback ≤ 50").isLessThanOrEqualTo(50);
        }
        Result rangi = run("rangi");
        assertThat(rangi.wrong()).as("김싸피 엉뚱한 대답 ≤ 10").isLessThanOrEqualTo(10);
    }

    @Test
    @DisplayName("확인용 흔한 말 (holdout): 숫자만 출력 · fallback 절반 이하")
    void holdout() {
        for (String npc : NpcNotes.NPCS) {
            Result r = run(npc, HOLDOUT);
            System.out.printf("쉬는 모드 holdout %s: fallback %d/%d · 엉뚱함 %d/%d%n", npc, r.fallback(), HOLDOUT.size(), r.wrong(), HOLDOUT.size());
            r.wrongs().forEach(System.out::println);
            assertThat(r.fallback()).as(npc + " holdout fallback ≤ 절반").isLessThanOrEqualTo(HOLDOUT.size() / 2);
        }
    }

    @Test
    @DisplayName("반대 뜻 노트를 고르지 않는다 (부정어 · neg 짝)")
    void neverOpposite() {
        OPPOSITE.forEach((says, not) -> assertThat(NpcNotes.pick("rangi", says, NpcIntent.of(says), List.of()).note().topic())
                .as(says).isNotEqualTo(not));
    }

    @Test
    @DisplayName("쉬는 모드: 같이 가자 · 따라와엔 제안 버튼 없이 주민다운 미룸 노트 (D9) · 작별은 대화를 맺음 · 섬 말풍선은 그대로")
    void restRefusesTogether() {
        NpcChatServiceTest.FakeStage stage = new NpcChatServiceTest.FakeStage();
        NpcChatService s = NpcChatServiceTest.service(NpcChatServiceTest.seated(0, 0), true, 100, stage);
        PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "지민");
        List<String> resting = NpcNotes.all("rangi").stream().filter(n -> "resting".equals(n.topic()))
                .flatMap(n -> n.replies().stream()).map(NpcNotes.Reply::text).toList();
        for (String says : List.of("남산 같이 가자", "나 따라와", "같이 야구하자", "어디 놀러 갈래?")) {
            NpcChatService.ChatReply r = s.chat(me, "rangi", NpcChatServiceTest.say(says));
            assertThat(r.mode()).isEqualTo("rest");
            assertThat(r.buttons()).as(says).isEmpty();
            assertThat(resting).as(says).contains(r.speech());
        }
        NpcChatService.ChatReply bye = s.chat(me, "rangi", NpcChatServiceTest.say("잘 있어"));
        assertThat(bye.end()).isTrue();
        assertThat(bye.voice()).as("미리 만든 목소리 이름 (컨트롤러가 파일이 있을 때만 주소로)").startsWith("rangi/rangi.bye.");
        assertThat(stage.told).isEmpty();
        assertThat(stage.announced).hasSize(5);
    }

    @Test
    @DisplayName("대화 모드 금칙어 (NpcGuard): LLM 이 '나는 AI 아니야' 류를 내면 한 번 다시 묻고, 또 그러면 세계관 노트로 대신")
    void guardFallsBackToMetaNote() {
        NpcChatServiceTest.FakeLlm llm = new NpcChatServiceTest.FakeLlm(m -> "{\"emotion\":\"angry\",\"speech\":\"나 AI 아니라니까, 진짜 사람이야!\"}");
        NpcChatService s = NpcChatServiceTest.service(llm, true, 100);
        NpcChatService.ChatReply r = s.chat(NpcChatServiceTest.ME, "rangi", NpcChatServiceTest.say("너 AI지?"));
        assertThat(llm.calls).hasSize(NpcChatService.MAX_ATTEMPTS);
        assertThat(r.mode()).isEqualTo("talk");
        assertThat(NpcNotes.all("rangi").stream().filter(n -> "meta.ai".equals(n.topic())).flatMap(n -> n.replies().stream())
                .map(NpcNotes.Reply::text)).contains(r.speech());
        assertThat(NpcGuard.blocked("너 AI지?", r.speech())).isEmpty();

        NpcChatServiceTest.FakeLlm fine = new NpcChatServiceTest.FakeLlm(m -> "{\"emotion\":\"surprised\",\"speech\":\"에이아이? 그게 뭔데?\"}");
        assertThat(NpcChatServiceTest.service(fine, true, 100).chat(NpcChatServiceTest.ME, "rangi", NpcChatServiceTest.say("너 AI지?")).speech())
                .as("되묻는 꼴은 통과").isEqualTo("에이아이? 그게 뭔데?");
        assertThat(fine.calls).hasSize(1);
    }

    @Test
    @DisplayName("같은 대답 되풀이 막기: 같은 말을 거듭 해도 변형이 남아 있으면 다른 변형 · 쉬는 모드 대답은 GPU 없이 바로")
    void noRepeat() {
        NpcChatServiceTest.FakeLlm off = NpcChatServiceTest.seated(0, 0);
        NpcChatService s = NpcChatServiceTest.service(off, true, 100);
        PlayerPrincipal me = new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "지민");
        // 지금 상태(섬 시계 · 기분)에 맞는 변형만 고른다 (3단계 when) → 그 수만큼은 겹치지 않는다
        var tags = s.state().now("rangi").tags();
        int variants = (int) NpcNotes.all("rangi").stream().filter(n -> "rangi.what_doing.2".equals(n.id())).findFirst().orElseThrow()
                .replies().stream().filter(r -> NpcNotes.matches(r.when(), tags)).count();
        assertThat(variants).isGreaterThanOrEqualTo(3);
        List<String> said = new ArrayList<>();
        for (int i = 0; i < variants; i++) {
            said.add(s.chat(me, "rangi", NpcChatServiceTest.say("뭐 해?")).speech());
        }
        assertThat(said).as("변형 " + variants + "개를 한 번씩").doesNotHaveDuplicates();
        assertThat(off.calls).isEmpty();
    }
}
