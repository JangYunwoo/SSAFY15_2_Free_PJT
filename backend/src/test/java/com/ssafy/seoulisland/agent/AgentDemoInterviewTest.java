package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.ssafy.seoulisland.agent.AgentDemoInterview.Intent;
import com.ssafy.seoulisland.island.Island;

/** 나현 시연 인터뷰 질문 분류: 의도별 30개 (총 150개) + 짧은 말 · 변형 · 오탐 · 다중 질문. */
class AgentDemoInterviewTest {
    static final Map<Intent,List<String>> EXAMPLES = Map.of(
        Intent.NAME, List.of("이름","이름?","이름 뭐야?","이름이 뭐야?","이름 뭐예요?","이름이 뭐에요?","이름이 뭐예요?","이름이 뭔가요?","이름 좀 알려줘","이름 알려주세요",
                "네 이름은 뭐야?","너 이름이 뭐니?","뭐라고 부르면 돼?","어떻게 불러드리면 될까요?","성함은요?","성함이 어떻게 되세요?","성함 좀 알려주세요","자기소개","자기소개해줘","자기소개해주세요",
                "간단히 자기소개 부탁드려요","본인 소개 부탁드립니다","한 분씩 소개해주세요","여러분 이름이 뭐예요?","다들 이름이 어떻게 돼요?","각자 이름을 말해주세요","한 명씩 이름 알려주세요","여기 계신 분들 자기소개 부탁해요","누구세요?","누구신지 소개해주시겠어요?"),
        Intent.FOOD, List.of("어제 뭐 먹었어?","어제 뭐 먹었어요?","어제 뭐 드셨어요?","어제는 뭐 먹었어?","어제는 뭐 드셨어요?","어제 어떤 음식 먹었어요?","어제 어떤 음식 드셨어요?","어제 먹은 음식이 뭐예요?","어제 먹은 거 알려줘","어제 드신 음식 알려주세요",
                "어제 저녁 뭐 먹었어요?","어제 저녁에 뭐 드셨어요?","어제 저녁 메뉴는요?","어젯밤에 뭐 먹었어요?","어제 식사 뭐 하셨어요?","어제 식사 메뉴가 뭐였어요?","어제 메뉴 뭐였어?","어제 맛있는 거 먹었어요?","어제 뭘 드셨나요?","어제 뭘 먹었나요?",
                "어제 먹었던 음식은요?","어제 드셨던 음식은요?","어제 저녁으로 뭘 먹었어?","어제 저녁으로 뭘 드셨나요?","어제 뭐 먹었는지 말해주세요","어제 드신 것 좀 알려주세요","여러분 어제 뭐 드셨어요?","다들 어제 뭐 먹었어요?","한 분씩 어제 먹은 음식 말해주세요","나현님은 어제 뭐 드셨어요?"),
        Intent.YESTERDAY, List.of("어제 뭐 했어?","어제 뭐 했어요?","어제 뭐 하셨어요?","어제는 뭐 했어?","어제는 뭐 하셨어요?","어제 어떻게 보냈어요?","어제 하루 어떻게 보내셨어요?","어제 뭐 하고 지냈어요?","어제 뭐 하면서 보냈어요?","어제 있었던 일 알려줘",
                "어제 있었던 일 말해주세요","어제 한 일 알려주세요","어제 하신 일은요?","어제 뭐 했는지 말해줘","어제 뭐 하셨는지 궁금해요","어제 하루 이야기해주세요","어제 특별한 일 있었어요?","어제 무슨 일 있었어요?","어제 재미있는 일 있었나요?","어제 근황 좀 알려줘",
                "어제 어떻게 지냈어?","어제는 어떻게 지내셨어요?","어제 하루는 어땠어요?","어제 뭐 하고 있었어요?","어제 무슨 활동 했어요?","어제 어떤 일 하셨어요?","여러분 어제 뭐 하셨어요?","다들 어제 어떻게 보냈어요?","한 분씩 어제 한 일 말해주세요","나현님은 어제 뭐 하셨어요?"),
        Intent.EMOTE, List.of("감정표현","감정 표현","감정 표현해줘","감정 표현해주세요","감정표현 해주세요","감정표현 한번 해줘","감정 표현 한 번 부탁드려요","지금 기분을 표현해주세요","지금 감정을 표현해봐","기분을 몸으로 표현해줘",
                "기분을 동작으로 보여주세요","감정을 동작으로 보여줘","몸으로 감정 표현해주세요","다 같이 감정 표현해주세요","모두 감정 표현해주세요","여러분 감정 표현해주세요","한 번씩 감정 표현해볼까요?","다들 지금 기분을 표현해주세요","리액션 해줘","리액션해주세요",
                "다 같이 리액션 해주세요","기쁜 표정 보여주세요","기뻐하는 모습 보여줘","기쁨을 표현해주세요","반가운 마음을 표현해주세요","오늘 만나서 반가운 마음을 몸으로 표현해주세요","이모트 해줘","이모트 한번 보여주세요","감정표현 버튼 눌러주세요","나현님도 감정 표현해주세요"),
        Intent.ACTIVITY, List.of("뭐 하고 싶어?","뭐 하고 싶어요?","뭐 하고 싶으세요?","지금 뭐 하고 싶어?","지금 뭐 하고 싶어요?","지금 뭐 하고 싶으세요?","이제 뭐 하고 싶어요?","이제 뭐 할래?","이제 뭐 할래요?","뭐 할래?",
                "뭐 할래요?","하고 싶은 거 있어?","하고 싶은 거 있어요?","하고 싶은 게 있나요?","하고 싶은 활동이 뭐예요?","어떤 활동 하고 싶어요?","뭘 하고 싶으세요?","뭘 하실래요?","지금 하고 싶은 일 말해주세요","자유시간에 뭐 할래요?",
                "자유시간 드릴게요 뭐 하고 싶으세요?","각자 뭐 하고 싶어요?","각자 하고 싶은 거 말해주세요","여러분 뭐 하고 싶으세요?","다들 뭐 할래요?","한 분씩 하고 싶은 활동 말해주세요","오늘 여기서 뭐 하고 싶어요?","이제 각자 뭘 하실 건가요?","무슨 활동을 하고 싶으신가요?","나현님은 뭐 하고 싶으세요?"));

    static Stream<Arguments> examples() {
        return EXAMPLES.entrySet().stream().flatMap(e -> e.getValue().stream().map(text -> Arguments.of(e.getKey(), text)));
    }
    static Intent single(String text) {
        var parsed = AgentDemoInterview.parse(text, "나현");
        assertThat(parsed.intents()).as(text).hasSizeLessThanOrEqualTo(1);
        return parsed.recognized() ? parsed.intents().getFirst() : null;
    }

    @Test void thirtyDistinctExamplesPerIntentOneHundredFiftyInAll() {
        assertThat(EXAMPLES).hasSize(5);
        EXAMPLES.forEach((intent, list) -> assertThat(new HashSet<>(list)).as(intent.name()).hasSize(30));
        assertThat(examples().count()).isEqualTo(150);
    }
    @ParameterizedTest(name = "{0}: {1}") @MethodSource("examples")
    void everyExampleMapsToItsIntent(Intent intent, String text) {
        assertThat(single(text)).as(text).isEqualTo(intent);
    }
    @Test void fixedLinesAreExactlyTheConfirmedWords() {
        assertThat(AgentDemoInterview.parse("이름이 뭐예요?", "나현").reply()).isEqualTo("나현입니다!");
        assertThat(AgentDemoInterview.parse("어제 뭐 드셨어요?", "나현").reply()).isEqualTo("마라탕 먹었어요!");
        assertThat(AgentDemoInterview.parse("어제 뭐 했어요?", "나현").reply()).isEqualTo("어제는 대출받아서 집샀어요!");
        assertThat(AgentDemoInterview.parse("뭐 하고 싶어요?", "나현").reply()).isEqualTo("전 낚시할래요!");
        assertThat(AgentDemoInterview.parse("감정표현", "나현").reply()).as("감정표현은 대사 없이 행동만").isEmpty();
    }
    // 2026-11-20 시연 대본의 질문 그대로
    @Test void theDemoScriptQuestionsGetTheirLines() {
        assertThat(AgentDemoInterview.parse("자기소개해주세요", "나현").reply()).isEqualTo("나현입니다!");
        assertThat(AgentDemoInterview.parse("어제 뭐 드셨나요", "나현").reply()).isEqualTo("마라탕 먹었어요!");
        assertThat(AgentDemoInterview.parse("어제 동글 서울에서 어떤 활동 하셨어요?", "나현").reply()).isEqualTo("어제는 대출받아서 집샀어요!");
        assertThat(AgentDemoInterview.parse("이제 어떤 컨텐츠 하시고 싶으신가요?", "나현").reply()).isEqualTo("전 낚시할래요!");
        assertThat(AgentDemoInterview.parse("네 이제 마음껏 진행해주세요!", "나현").reply()).as("2026-11-20: 대사 없이 인사하고 헤어짐").isEmpty();
    }
    @ParameterizedTest @ValueSource(strings = {"네 이제 마음껏 진행해주세요!", "이제 마음껏 진행해 주세요", "네, 진행해주세요", "자유롭게 진행하세요", "마음껏 즐겨주세요", "이제 시작해주세요", "네 맘껏 진행하셔도 돼요"})
    void proceedRequests(String text) { assertThat(single(text)).as(text).isEqualTo(Intent.PROCEED); }
    @ParameterizedTest @ValueSource(strings = {"어떤 컨텐츠 하고 싶어요?", "무슨 콘텐츠 하시고 싶으세요?", "어떤 게임 하고 싶으세요?", "하고 싶은 컨텐츠 있어요?"})
    void contentQuestionsAreActivityQuestions(String text) { assertThat(single(text)).as(text).isEqualTo(Intent.ACTIVITY); }
    @ParameterizedTest @ValueSource(strings = {"진행하지 마세요", "아직 시작하지 마", "진행 방법이 뭐예요?"})
    void notAProceed(String text) { assertThat(single(text)).as(text).isNotEqualTo(Intent.PROCEED); }
    @ParameterizedTest @ValueSource(strings = {"이름", "이름?", "  이름  ", "이름!!", "자기소개", "자기 소개", "감정표현", "감정표현.", "이름이 뭐에요", "이름이   뭐예요 ?", "자기소개 해 주세요", "감정 표현 해 주세요"})
    void shortAndSpacedInputs(String text) {
        assertThat(AgentDemoInterview.parse(text, "나현").recognized()).as(text).isTrue();
    }
    @Test void spacingPunctuationAndPolitenessVariantsGiveTheSameIntent() {
        for (String t : List.of("어제뭐드셨어요", "어제 뭐 드셨어요!!", "어제 뭐 먹었냐", "어제 뭐 먹었니?")) assertThat(single(t)).as(t).isEqualTo(Intent.FOOD);
        for (String t : List.of("이름 뭐임", "이름이뭐야", "성함이 어떻게 되시나요?")) assertThat(single(t)).as(t).isEqualTo(Intent.NAME);
        assertThat(AgentDemoInterview.parse("나현아 이름이 뭐야?", "나현").intents()).containsExactly(Intent.NAME);
        assertThat(AgentDemoInterview.parse("나현씨는 뭐 하고 싶어요?", "나현").intents()).containsExactly(Intent.ACTIVITY);
    }
    @ParameterizedTest @ValueSource(strings = {"물고기 이름이 뭐예요?", "이 차 이름이 뭐야?", "농장 이름 알려줘", "내 이름 기억해?", "오퍼레이터 이름이 뭐예요?", "이름 바꾸고 싶어요", "이름 말하지 마세요", "자기소개하지 마세요"})
    void notANameQuestion(String text) { assertThat(single(text)).as(text).isNotEqualTo(Intent.NAME); }
    @ParameterizedTest @ValueSource(strings = {"오늘 뭐 먹었어요?", "내일 뭐 먹을 거예요?", "마라탕 좋아해요?", "어제 뭐 했어요?"})
    void notYesterdaysFood(String text) { assertThat(single(text)).as(text).isNotEqualTo(Intent.FOOD); }
    @ParameterizedTest @ValueSource(strings = {"어제 뭐 먹었어요?", "오늘 뭐 했어요?", "어제 집 샀다고 했죠?", "대출 금리가 얼마예요?"})
    void notYesterdaysDoing(String text) { assertThat(single(text)).as(text).isNotEqualTo(Intent.YESTERDAY); }
    @ParameterizedTest @ValueSource(strings = {"감정표현 버튼 어디 있어요?", "감정표현은 어떻게 해요?", "감정 표현하지 마세요", "리액션하지 마세요"})
    void notAnEmoteRequest(String text) { assertThat(AgentDemoInterview.parse(text, "나현").recognized()).as(text).isFalse(); }
    @ParameterizedTest @ValueSource(strings = {"지금 뭐 하고 있어요?", "어제 뭐 하고 싶었어요?", "낚시하지 마세요", "뭘 하고 싶든 잠깐 기다리세요"})
    void notAnActivityQuestion(String text) { assertThat(single(text)).as(text).isNotEqualTo(Intent.ACTIVITY); }
    @ParameterizedTest @ValueSource(strings = {"따라오지 마", "아직 출발하지 마", "따라오기 기능은 어떻게 써요?"})
    void notADeparture(String text) { assertThat(AgentDemoInterview.parse(text, "나현").recognized()).as(text).isFalse(); }
    @ParameterizedTest @ValueSource(strings = {"같이 가자", "같이 가요", "같이 가볼까요?", "그럼 같이 가볼까요?", "따라와", "따라오세요", "저 따라오세요", "낚시하러 가자", "낚시하러 가요", "이제 출발하자", "출발할까요?"})
    void departureRequests(String text) { assertThat(single(text)).as(text).isEqualTo(Intent.DEPART); }
    @Test void aQuestionPointedAtSomeoneElseIsNotNahyuns() {
        for (String t : List.of("주현아 이름이 뭐야?", "주현님은 뭐 하고 싶으세요?", "윤우씨 어제 뭐 드셨어요?", "선생님 자기소개해주세요", "주현님 감정 표현해주세요"))
            assertThat(AgentDemoInterview.parse(t, "나현").recognized()).as(t).isFalse();
        for (String t : List.of("나현님은 뭐 하고 싶으세요?", "나현아 이름이 뭐야?", "여러분 이름이 뭐예요?", "누구야?", "이름이 뭐야"))
            assertThat(AgentDemoInterview.parse(t, "나현").recognized()).as(t).isTrue();
    }
    @Test void nowDoingVersusWantingAndFoodVersusDoingStayApart() {
        assertThat(single("지금 뭐 하고 있어요?")).isNull();
        assertThat(single("지금 뭐 하고 싶어요?")).isEqualTo(Intent.ACTIVITY);
        assertThat(single("어제 뭐 먹었어요?")).isEqualTo(Intent.FOOD);
        assertThat(single("어제 뭐 했어요?")).isEqualTo(Intent.YESTERDAY);
        assertThat(single("이름이 뭐예요?")).isEqualTo(Intent.NAME);
        assertThat(single("물고기 이름이 뭐예요?")).isNull();
    }
    @Test void unknownWordsAreNotDemoQuestions() {
        for (String t : List.of("매웠어요?", "날씨 좋네요", "양자역학 설명해 줘", "", "   ")) assertThat(AgentDemoInterview.parse(t, "나현").recognized()).as(t).isFalse();
    }
    @Test void clearMultiQuestionsAnswerInOrderOnceEach() {
        assertThat(AgentDemoInterview.parse("자기소개하고 어제 뭐 먹었는지도 말해주세요", "나현").reply()).isEqualTo("나현입니다! 마라탕 먹었어요!");
        assertThat(AgentDemoInterview.parse("어제 뭐 드셨고 뭐 하셨어요?", "나현").reply()).isEqualTo("마라탕 먹었어요! 어제는 대출받아서 집샀어요!");
        assertThat(AgentDemoInterview.parse("어제 뭐 하셨고 뭐 드셨어요?", "나현").reply()).as("질문 순서대로").isEqualTo("어제는 대출받아서 집샀어요! 마라탕 먹었어요!");
        assertThat(AgentDemoInterview.parse("이름이 뭐예요, 이름 알려주세요", "나현").reply()).as("같은 의도는 한 번").isEqualTo("나현입니다!");
        var withEmote = AgentDemoInterview.parse("자기소개하고 감정 표현해주세요", "나현");
        assertThat(withEmote.intents()).containsExactly(Intent.NAME, Intent.EMOTE);
        assertThat(withEmote.reply()).isEqualTo("나현입니다!");assertThat(withEmote.emote()).isEqualTo("sobad");
    }
    @Test void negationOnlyRemovesItsOwnPart() {
        assertThat(AgentDemoInterview.parse("자기소개는 하지 말고 어제 먹은 것만 말해주세요", "나현").intents()).containsExactly(Intent.FOOD);
        assertThat(AgentDemoInterview.parse("이름은 말하지 말고 어제 뭐 했는지 말해줘", "나현").reply()).isEqualTo("어제는 대출받아서 집샀어요!");
    }
    @Test void ambiguousMixturesGoToOrdinaryConversation() {
        for (String t : List.of("이름이 뭐예요, 그리고 매웠어요?", "자기소개하고 물고기 이름도 알려줘", "같이 가자, 이름이 뭐예요", "감정표현 버튼 어디 있고 이름이 뭐예요"))
            assertThat(AgentDemoInterview.parse(t, "나현").recognized()).as(t).isFalse();
    }
    // 2026-11-20 시연: 감정표현은 무엇을 말해도 she's so bad (sobad) 하나 · 기분을 물어도 감정표현
    @Test void everyEmoteRequestAndAMoodQuestionIsSheIsSoBad() {
        for (String t : List.of("감정 표현해주세요", "기쁜 표정 보여주세요", "하트 보여줘", "박수 쳐줘", "감정표현해달라", "지금 기분이 어때요?", "지금 기분이 어떤지", "기분 어떠세요?"))
            assertThat(AgentDemoInterview.parse(t, "나현").emote()).as(t).isEqualTo("sobad");
        assertThat(single("지금 기분이 어때요?")).isEqualTo(Intent.EMOTE);
        assertThat(Island.isEmote("sobad")).isTrue();
    }
    @Test void eachOfTheThreeHasTheirOwnLines() {
        var lines = AgentDemoInterview.LINES_BY_NAME;
        assertThat(lines.keySet()).containsExactly("나현", "현민", "다영");
        assertThat(AgentDemoInterview.parse("자기소개해주세요", "현민").reply(lines.get("현민"))).isEqualTo("안녕하세요~ 저는 현민이에요!");
        assertThat(AgentDemoInterview.parse("어제 뭐 드셨나요", "현민").reply(lines.get("현민"))).isEqualTo("어제는 피자 시켜 먹었어요~");
        assertThat(AgentDemoInterview.parse("어제 동글 서울에서 어떤 활동 하셨어요?", "현민").reply(lines.get("현민"))).isEqualTo("어제는 레이싱 하면서 놀았어요!");
        assertThat(AgentDemoInterview.parse("이제 어떤 컨텐츠 하시고 싶으신가요?", "현민").reply(lines.get("현민"))).isEqualTo("저는 농사 지으러 갈래요~");
        assertThat(AgentDemoInterview.parse("다영님은 어제 뭐 드셨어요?", "다영").reply(lines.get("다영"))).isEqualTo("어제는 족발을 먹었습니다.");
        assertThat(AgentDemoInterview.parse("어제 뭐 했어요?", "다영").reply(lines.get("다영"))).isEqualTo("어제는 한강에서 오리배를 탔습니다.");
        assertThat(AgentDemoInterview.parse("뭐 하고 싶어요?", "다영").reply(lines.get("다영"))).isEqualTo("저는 좀 쉬고 싶습니다.");
        assertThat(AgentDemoInterview.addressesSomeoneElse("현민님은 어제 뭐 드셨어요?", "다영")).isTrue();
        assertThat(AgentDemoInterview.addressesSomeoneElse("현민님은 어제 뭐 드셨어요?", "현민")).isFalse();
    }

    // ── 설정 · 식별 · 상태 ─────────────────────────────────
    final UUID operator = UUID.randomUUID(), nahyun = UUID.randomUUID(), other = UUID.randomUUID();
    AgentDemoInterview service(boolean enabled, String operatorId, UUID agentFound) {
        var db = mock(JdbcClient.class, RETURNS_DEEP_STUBS);
        when(db.sql(anyString()).param(any()).query(UUID.class).optional()).thenReturn(Optional.ofNullable(agentFound));
        return new AgentDemoInterview(enabled, operatorId, "", db, mock(Island.class));
    }
    @Test void appliesToTheConfiguredOperatorOrAnyoneWhenUnsetAndOnlyTheConfiguredAgent() {
        var on = service(true, operator.toString(), nahyun);
        assertThat(on.applies(operator, nahyun)).isTrue();
        assertThat(on.applies(other, nahyun)).as("다른 발화자").isFalse();
        assertThat(on.applies(operator, other)).as("다른 주민 (이름이 나현이어도)").isFalse();
        assertThat(service(false, operator.toString(), nahyun).applies(operator, nahyun)).as("스위치 꺼짐").isFalse();
        var anyone = service(true, "", nahyun);
        assertThat(anyone.applies(operator, nahyun)).as("오퍼레이터 미설정 = 누구나").isTrue();
        assertThat(anyone.applies(other, nahyun)).as("오퍼레이터 미설정 = 누구나").isTrue();
        assertThat(anyone.operator(nahyun)).as("나현 자신은 진행자가 아님").isFalse();
        assertThat(service(false, "", nahyun).applies(operator, nahyun)).as("스위치 꺼짐").isFalse();
        assertThat(service(true, "not-a-uuid", nahyun).applies(operator, nahyun)).as("잘못된 오퍼레이터 ID").isFalse();
        assertThat(service(true, operator.toString(), null).applies(operator, nahyun)).as("나현 계정을 못 찾음").isFalse();
    }
    @Test void fishingChoiceIsStateResetByFarewellAndBragDedupIsPerEventWindow() {
        var s = service(true, operator.toString(), nahyun);
        long[] now = {1_000};s.clock(() -> now[0]);
        assertThat(s.choseFishing(nahyun)).isFalse();
        s.chooseFishing(nahyun);assertThat(s.choseFishing(nahyun)).isTrue();
        s.reset(nahyun);assertThat(s.choseFishing(nahyun)).isFalse();
        UUID fish = UUID.randomUUID(), fish2 = UUID.randomUUID();
        assertThat(s.firstBrag(operator, fish)).isTrue();
        assertThat(s.firstBrag(operator, fish)).as("같은 자랑의 재전달").isFalse();
        assertThat(s.firstBrag(operator, fish2)).as("다른 물고기는 새 자랑").isTrue();
        now[0] += AgentDemoInterview.BRAG_DEDUP_MS;
        assertThat(s.firstBrag(operator, fish)).as("시간이 지난 같은 물고기 자랑은 새 자랑").isTrue();
    }
}
