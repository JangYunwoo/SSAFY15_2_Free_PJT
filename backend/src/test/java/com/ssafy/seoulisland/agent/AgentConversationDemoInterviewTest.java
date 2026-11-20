package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.Island.ConversationResident;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.property.PropertyVisits;
import tools.jackson.databind.json.JsonMapper;

/** 나현 시연 인터뷰가 실제 대화 경로(address → turn → 답 · 감정표현 · 동행 · 동승 · 자랑)에 붙어 있는지. */
class AgentConversationDemoInterviewTest {
    final UUID op = UUID.randomUUID(), human = UUID.randomUUID(), nahyun = UUID.randomUUID(), other = UUID.randomUUID();
    final Island island = mock(Island.class);
    final AgentAccounts accounts = mock(AgentAccounts.class);
    final AgentChatTurns turns = mock(AgentChatTurns.class);
    final AgentConversationModel model = mock(AgentConversationModel.class);
    final AgentConversationKnowledge knowledge = mock(AgentConversationKnowledge.class);
    final PropertyVisits visits = mock(PropertyVisits.class);
    final AtomicReference<List<ConversationResident>> present = new AtomicReference<>();
    AgentConversation service;
    AgentInteractions interactions;
    Interview interview;

    /** 실제 분류 · 식별 · 상태 로직에 DB 조회만 바꾼 것 (나현 = nahyun, 가진 물고기 = fish). */
    class Interview extends AgentDemoInterview {
        Map<String,Object> fish;
        Interview(boolean enabled, String operator) { super(enabled, operator, "", mock(JdbcClient.class), island); }
        @Override public UUID agent() { return active() ? nahyun : null; }
        @Override Map<String,Object> latestFish(UUID agent) { return fish; }
    }
    ConversationResident resident(UUID id, String name, double x, String connection) { return new ConversationResident(id, "m" + id, name, "world", x, 0, connection); }

    @BeforeEach void setup() {
        present.set(List.of(resident(op, "진행자", 0, "c-op"), resident(human, "주현", 1, "c-h"), resident(nahyun, "나현", 2, "c-n"), resident(other, "세연", 3, "c-o")));
        when(island.conversationResidents()).thenAnswer(i -> present.get());
        when(island.conversationAllowed(any())).thenReturn(true);
        when(island.conversationSay(any(), any(), any(), anyBoolean(), any(), any())).thenReturn(true);
        when(island.agentEmote(any(), any())).thenReturn(true);
        when(accounts.isAgent(any())).thenAnswer(i -> Set.of(nahyun, other).contains(i.getArgument(0)));
        when(accounts.agentIdsAmong(any())).thenReturn(Set.of(nahyun, other));
        when(turns.relation(any(), any(), anyBoolean())).thenReturn(new AgentChatTurns.Relation("stranger", "polite"));
        interactions = mock(AgentInteractions.class);
        when(interactions.enabled()).thenReturn(true);
        when(interactions.demo()).thenReturn(true);
        when(interactions.current(any(), any())).thenReturn(null); // 계획 없음 (mockito 기본값은 빈 Map)
        when(interactions.propose(any(), any(), any(), any(), any(), any(), any(), any())).thenReturn(Map.of("id", UUID.randomUUID(), "reply", "지금 갈게요.", "state", "PROPOSED", "status", "PROPOSED", "mode", "follow"));
        when(interactions.pause(any(), any(), any(), any(), any(), any())).thenReturn(Map.of("id", UUID.randomUUID(), "reply", "", "state", "PROPOSED", "status", "PROPOSED", "mode", "conversation"));
        var db = mock(JdbcClient.class, RETURNS_DEEP_STUBS);
        when(db.sql(anyString()).param(any()).query(String.class).optional()).thenReturn(Optional.of("{}"));
        service = new AgentConversation(island, accounts, turns, visits, model, db, JsonMapper.builder().build(), knowledge, interactions);
        interview = new Interview(true, op.toString());
        service.interview(interview);
    }
    UUID open(UUID user, UUID agent) { return (UUID) service.open(user, new AgentConversation.Open(agent)).get("sessionId"); }
    Map<String,Object> say(UUID user, UUID session, String text) { return service.turn(user, new AgentConversation.Turn(session, UUID.randomUUID(), text)); }
    void verifyAgentSaid(String line) { verify(island, atLeastOnce()).conversationSay(any(), argThat(r -> r.playerId().equals(nahyun)), any(), eq(true), eq(line), any()); }

    // 2026-11-20: 나현을 뺀 AI 주민의 말은 말풍선 없이 (모든 화면) — 섬에 누가 그런지 알려 준다
    @Test void otherAgentsTalkWithoutBubblesButNahyunAndPeopleKeepThem() {
        @SuppressWarnings("unchecked")
        var who = org.mockito.ArgumentCaptor.forClass(java.util.function.Predicate.class);
        verify(island, atLeastOnce()).quietBubbles(who.capture());
        java.util.function.Predicate<UUID> quiet = who.getValue();
        assertThat(quiet.test(other)).as("다른 AI 주민").isTrue();
        assertThat(quiet.test(nahyun)).as("나현").isFalse();
        assertThat(quiet.test(op)).as("사람").isFalse();
    }
    @Test void theOperatorGetsTheConfirmedLinesWithoutAnyModel() {
        UUID s = open(op, nahyun);
        assertThat(say(op, s, "이름이 뭐예요?")).containsEntry("reply", "나현입니다!").containsEntry("by", "demo-interview").containsEntry("intent", "DEMO_INTERVIEW");
        assertThat(say(op, s, "어제 뭐 드셨어요?")).containsEntry("reply", "마라탕 먹었어요!");
        assertThat(say(op, s, "어제 뭐 하셨어요?")).containsEntry("reply", "어제는 대출받아서 집샀어요!");
        assertThat(say(op, s, "이름이 뭐예요?")).as("순서와 상관없이 다시 물어도 같은 답").containsEntry("reply", "나현입니다!");
        assertThat(say(op, s, "어제 뭐 드셨고 뭐 하셨어요?")).containsEntry("reply", "마라탕 먹었어요! 어제는 대출받아서 집샀어요!");
        verifyAgentSaid("나현입니다!");verifyAgentSaid("마라탕 먹었어요!");
        verifyNoInteractions(model);
    }
    @Test void switchedOffOrUnconfiguredOrAnotherSpeakerOrAnotherResidentKeepsTheOldConversation() {
        for (var setup : List.<Runnable>of(() -> service.interview(new Interview(false, op.toString())), () -> service.interview(new Interview(false, "")), () -> service.interview(new Interview(true, "not-a-uuid")))) {
            setup.run();UUID s = open(op, nahyun);
            assertThat(say(op, s, "이름이 뭐예요?").get("by")).as("시연 모드 꺼짐 / 잘못된 오퍼레이터 ID").isNotEqualTo("demo-interview");
            service.close(op, new AgentConversation.Close(s));
        }
        service.interview(interview);
        UUID byHuman = open(human, nahyun);
        assertThat(say(human, byHuman, "이름이 뭐예요?").get("by")).as("오퍼레이터가 아닌 사람").isNotEqualTo("demo-interview");
        UUID toOther = open(op, other);
        assertThat(say(op, toOther, "이름이 뭐예요?").get("by")).as("나현이 아닌 주민").isNotEqualTo("demo-interview");
    }
    @Test void aResidentMerelyNamedNahyunIsNotTheConfiguredOne() {
        present.set(List.of(resident(op, "진행자", 0, "c-op"), resident(other, "나현", 3, "c-o")));
        UUID s = open(op, other);
        assertThat(say(op, s, "이름이 뭐예요?").get("by")).isNotEqualTo("demo-interview");
        assertThat(service.address(op, new AgentConversation.Address("여러분 이름이 뭐예요?"))).doesNotContainEntry("playerId", nahyun);
    }
    static void waitForAnswers() { try { Thread.sleep(AgentConversation.DEMO_ANSWER_DELAY_MS + 900 + 900 + AgentConversation.DEMO_ANSWER_JITTER_MS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }
    // 2026-11-20: 대화 모드 없이 섬 채팅으로 묻고, 따라오는 나현이 섬 채팅으로 답한다
    @Test void theFollowedPresentersIslandChatQuestionIsAnsweredByNahyunInIslandChat() {
        var started = service.startScriptedFollow(op, nahyun, true);
        assertThat(started).containsEntry("quiet", true);
        service.heardIslandChat(op, "자기소개해주세요");
        service.heardIslandChat(op, "감정표현해주세요");
        waitForAnswers();
        verify(island).conversationSay(argThat(r -> r.playerId().equals(op)), argThat(r -> r.playerId().equals(nahyun)), any(), eq(true), eq("나현입니다!"), isNull());
        verify(island).agentEmote(nahyun, "sobad");
        verify(island, never()).conversationSay(any(), any(), any(), eq(false), any(), any()); // 진행자 말은 다시 보내지 않음
    }
    @Test void islandChatIsIgnoredWhenNahyunIsNotFollowingOrTheWordsAreNotAQuestion() {
        service.heardIslandChat(op, "자기소개해주세요"); // 따라오지 않음
        service.startScriptedFollow(op, nahyun, true);
        service.heardIslandChat(op, "다들 안녕하세요"); // 정해진 질문 아님
        service.heardIslandChat(op, "주현아 이름이 뭐야?"); // 다른 사람 지목
        service.heardIslandChat(human, "자기소개해주세요"); // 나현을 데리고 있지 않은 사람
        waitForAnswers();
        verify(island, never()).conversationSay(any(), any(), any(), anyBoolean(), any(), any());
        verify(island, never()).agentEmote(any(), argThat(e -> !"wave".equals(e))); // 따라오기 시작 인사만
    }
    // 2026-11-20: 따라오는 세 명 (나현 → 현민 → 종빈) 차례 대답 · 이름 지목 · 진행 허락 · 감정표현
    com.ssafy.seoulisland.demo.DemoTrio trioFollowing(String... names) {
        var trio = mock(com.ssafy.seoulisland.demo.DemoTrio.class);
        List<com.ssafy.seoulisland.demo.DemoTrio.Def> defs = new ArrayList<>();
        for (var d : com.ssafy.seoulisland.demo.DemoTrio.DEFS) if (List.of(names).contains(d.name())) defs.add(d);
        when(trio.followersOf(op)).thenReturn(defs);
        when(trio.followersOf(eq(op), anyLong())).thenReturn(defs);
        service.trio(trio);
        return trio;
    }
    @Test void everyoneFollowingAnswersInOrderWithTheirOwnLines() {
        var trio = trioFollowing("현민", "종빈");
        service.startScriptedFollow(op, nahyun, true);
        service.heardIslandChat(op, "여러분 자기소개해주세요");
        try { Thread.sleep(AgentConversation.DEMO_ANSWER_DELAY_MS + 2 * AgentConversation.DEMO_ANSWER_GAP_MS + 900 + 900 + AgentConversation.DEMO_ANSWER_JITTER_MS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        var order = inOrder(island, trio);
        order.verify(island).conversationSay(any(), argThat(r -> r.playerId().equals(nahyun)), any(), eq(true), eq("나현입니다!"), isNull());
        order.verify(trio).say("hyunmin", "안녕하세요~ 저는 현민이에요!");
        order.verify(trio).say("jongbin", "반갑습니다. 종빈이라고 합니다.");
    }
    @Test void aNamedQuestionGetsOnlyThatPersonsAnswer() {
        var trio = trioFollowing("현민", "종빈");
        service.startScriptedFollow(op, nahyun, true);
        service.heardIslandChat(op, "현민님은 어제 뭐 드셨어요?");
        waitForAnswers();
        verify(trio).say("hyunmin", "어제는 피자 시켜 먹었어요~");
        verify(trio, never()).say(eq("jongbin"), any());
        verify(island, never()).conversationSay(any(), any(), any(), eq(true), any(), any());
    }
    @Test void theTrioAnswersEvenWithoutNahyun() {
        var trio = trioFollowing("종빈");
        service.heardIslandChat(op, "이제 뭐 하고 싶으세요?");
        waitForAnswers();
        verify(trio).say("jongbin", "저는 좀 쉬고 싶습니다.");
    }
    @Test void feelingsAreADifferentEmoteForEachOfTheThree() {
        var trio = trioFollowing("현민", "종빈");
        service.startScriptedFollow(op, nahyun, true);
        service.heardIslandChat(op, "지금 기분이 어때요?");
        try { Thread.sleep(AgentConversation.DEMO_ANSWER_DELAY_MS + 2 * AgentConversation.DEMO_ANSWER_GAP_MS + 900 + 900 + AgentConversation.DEMO_ANSWER_JITTER_MS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        verify(island).agentEmote(nahyun, "sobad");
        verify(trio).emote("hyunmin", "dance");
        verify(trio).emote("jongbin", "hooray");
        verify(trio, never()).say(any(), any());
        verify(island, never()).conversationSay(any(), any(), any(), eq(true), any(), any());
    }
    @Test void theFollowingNpcsBragTheirOwnFishWithoutAWordEvenWithoutNahyun() {
        var trio = trioFollowing("현민", "종빈");
        service.reactToFishShow(op, UUID.randomUUID());
        try { Thread.sleep(AgentConversation.FISH_SHOW_REPLY_DELAY_MS + 2 * AgentConversation.DEMO_BRAG_GAP_MS + 800); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        verify(trio).showFish("hyunmin");
        verify(trio).showFish("jongbin");
        verify(trio, never()).say(any(), any());
        verify(island, never()).showFish(any(), any()); // 나현은 따라오지 않음
    }
    @Test void afterAMinigameNahyunEndsTheFollowQuietlyAndGoesBackToFishing() {
        UUID s = (UUID) service.startScriptedFollow(op, nahyun, true).get("sessionId");
        present.set(List.of(resident(op, "진행자", 0, "c-op"), resident(nahyun, "나현", 2, "c-n")));
        var inGame = List.of(new ConversationResident(op, "m" + op, "진행자", "mini:racing", 0, 0, "c-op"), resident(nahyun, "나현", 2, "c-n"));
        service.demoGameCheck(inGame);
        assertThat(service.partnerOf(op)).isEqualTo(nahyun);
        service.demoGameCheck(present.get());
        assertThat(service.partnerOf(op)).as("섬으로 돌아오면 동행 끝").isNull();
        verify(interactions).cancelOpen(eq(op), eq(nahyun), eq(AgentInteractions.FAREWELL));
        assertThatThrownBy(() -> service.keepalive(op, new AgentConversation.Close(s))).hasFieldOrPropertyWithValue("code", "DEMO_ENDED");
    }
    @Test void goAheadSendsEveryoneOffWithAWaveAndNoWords() {
        var trio = trioFollowing("현민", "종빈");
        service.startScriptedFollow(op, nahyun, true);
        service.heardIslandChat(op, "네 이제 마음껏 진행해주세요!");
        waitForAnswers();
        assertThat(service.partnerOf(op)).as("나현과의 동행 끝").isNull();
        verify(island, times(2)).agentEmote(nahyun, "wave"); // 따라올 때 한 번 · 헤어질 때 한 번
        verify(interactions).cancelOpen(eq(op), eq(nahyun), eq(AgentInteractions.FAREWELL));
        verify(trio).leave(eq("hyunmin"), anyLong());
        verify(trio).leave(eq("jongbin"), anyLong());
        verify(island, never()).conversationSay(any(), any(), any(), eq(true), any(), any());
        verify(trio, never()).say(any(), any());
    }
    @Test void nahyunSaysNothingButTheFixedAnswers() {
        UUID s = (UUID) service.startScriptedFollow(op, nahyun, true).get("sessionId");
        for (String text : List.of("뭐해?", "안녕", "오늘 날씨 어때?", "차 타고 가자", "같이 낚시하자", "잘 지냈어?")) {
            var r = say(op, s, text);
            assertThat(r).as(text).containsEntry("reply", "").containsEntry("by", "silent");
        }
        verify(island, never()).conversationSay(any(), any(), any(), eq(true), any(), any());
        verifyNoInteractions(model);
        assertThat(say(op, s, "이름이 뭐예요?")).containsEntry("reply", "나현입니다!");
    }
    // 2026-11-20 시연: 나현은 더블클릭으로 따라오는 중일 때만 답한다
    @Test void nahyunIgnoresQuestionsUntilSheIsFollowingByDoubleClick() {
        for (String text : List.of("여러분 이름이 뭐예요?", "나현님 이름이 뭐예요?", "나현아 어제 뭐 먹었어?", "어제 뭐 드셨나요?"))
            assertThat(service.address(op, new AgentConversation.Address(text))).as(text).containsEntry("handled", false);
        verify(interactions, never()).pause(any(), any(), any(), any(), any(), any());
        UUID s = (UUID) service.startScriptedFollow(op, nahyun, true).get("sessionId");
        // 따라오는 중: 이름으로 불러도 새 대화를 열지 않고(동행 유지) 지금 동행 대화로 간다
        assertThat(service.address(op, new AgentConversation.Address("나현님 이름이 뭐예요?"))).containsEntry("handled", false);
        assertThat(service.address(op, new AgentConversation.Address("여러분 이름이 뭐예요?"))).containsEntry("handled", false);
        assertThat(service.partnerOf(op)).isEqualTo(nahyun);
        assertThat(say(op, s, "자기소개해주세요")).containsEntry("reply", "나현입니다!");
        assertThat(say(op, s, "어제 뭐 드셨나요")).containsEntry("reply", "마라탕 먹었어요!");
        assertThat(say(op, s, "어제 동글 서울에서 어떤 활동 하셨어요?")).containsEntry("reply", "어제는 대출받아서 집샀어요!");
        assertThat(say(op, s, "이제 어떤 컨텐츠 하시고 싶으신가요?")).containsEntry("reply", "전 낚시할래요!");
        assertThat(say(op, s, "네 이제 마음껏 진행해주세요!")).containsEntry("reply", "");
        verifyNoInteractions(model);
    }
    @Test void questionsForSomeoneElseOrOrdinaryWordsAreNotRoutedToNahyun() {
        assertThat(service.address(op, new AgentConversation.Address("주현아 이름이 뭐야?"))).containsEntry("handled", false);
        assertThat(service.address(op, new AgentConversation.Address("다들 안녕하세요"))).containsEntry("handled", false);
        assertThat(service.address(op, new AgentConversation.Address("같이 가자"))).as("낚시 선택 전 전체 출발 말").containsEntry("handled", false);
        assertThat(service.address(human, new AgentConversation.Address("여러분 이름이 뭐예요?"))).as("오퍼레이터가 아닌 사람").containsEntry("handled", false);
    }
    @Test void callingAnotherParticipantMidConversationKeepsNahyunAndHerFollow() {
        UUID s = open(op, nahyun);
        // 화면이 호명으로 보고 address 로 보내는 말 ("주현아 …")
        assertThat(service.address(op, new AgentConversation.Address("주현아 이름이 뭐야?"))).containsEntry("handled", true).containsEntry("spoken", true);
        assertThat(service.partnerOf(op)).isEqualTo(nahyun);
        verify(interactions, never()).cancelOpen(any(), any());
        verify(interactions, never()).cancelPending(any(), any());
        verify(island).conversationSay(any(), any(), any(), eq(false), eq("주현아 이름이 뭐야?"), isNull());
        // 대화창으로 바로 오는 지목 ("주현님은 …"): 나현은 끼어들지 않는다
        var aside = say(op, s, "주현님은 뭐 하고 싶으세요?");
        assertThat(aside).containsEntry("silent", true).containsEntry("reply", "").containsEntry("by", "demo-interview-aside");
        assertThat(interview.choseFishing(nahyun)).isFalse();
        verify(island, never()).conversationSay(any(), any(), any(), eq(true), any(), any());
        verifyNoInteractions(model);
        assertThat(service.keepalive(op, new AgentConversation.Close(s))).containsEntry("sessionId", s);
    }
    @Test void anEmoteRequestPressesTheRealEmoteOncePerMessage() {
        UUID s = open(op, nahyun), request = UUID.randomUUID();
        var first = service.turn(op, new AgentConversation.Turn(s, request, "감정 표현해주세요"));
        assertThat(first).containsEntry("silent", true).containsEntry("reply", "").containsEntry("emote", "sobad").containsEntry("emoted", true);
        assertThat(service.turn(op, new AgentConversation.Turn(s, request, "감정 표현해주세요"))).as("같은 메시지 재전달").isEqualTo(first);
        verify(island, times(1)).agentEmote(nahyun, "sobad");
        say(op, s, "감정 표현해주세요");
        verify(island, times(2)).agentEmote(nahyun, "sobad");
        say(op, s, "하트 보여줘");verify(island, times(3)).agentEmote(nahyun, "sobad"); // 시연: 무엇을 말해도 sobad
        verify(island, never()).conversationSay(any(), any(), any(), eq(true), any(), any());
        var both = say(op, s, "자기소개하고 감정 표현해주세요");
        assertThat(both).containsEntry("reply", "나현입니다!").containsEntry("emoted", true);
        verify(island, times(4)).agentEmote(nahyun, "sobad");
    }
    @Test void anEmoteThatCouldNotBeShownIsNotReportedAsDone() {
        when(island.agentEmote(any(), any())).thenReturn(false);
        UUID s = open(op, nahyun);
        assertThat(say(op, s, "감정표현")).containsEntry("emoted", false).containsEntry("reply", "");
        verify(island, never()).conversationSay(any(), any(), any(), eq(true), any(), any());
    }
    @Test void choosingFishingDoesNotStartAFollowButTheDepartureDoesOnce() {
        UUID s = open(op, nahyun);
        assertThat(say(op, s, "뭐 하고 싶어요?")).containsEntry("reply", "전 낚시할래요!");
        assertThat(interview.choseFishing(nahyun)).isTrue();
        verify(interactions, never()).propose(any(), any(), any(), any(), any(), any(), any(), any());
        verify(interactions, never()).pause(any(), any(), any(), any(), any(), any());
        assertThat(say(op, s, "아직 출발하지 마")).doesNotContainEntry("by", "demo-interview");
        verify(interactions, never()).propose(any(), any(), any(), any(), any(), any(), any(), any());
        when(interactions.current(op, nahyun)).thenReturn(null);
        var go = say(op, s, "그럼 같이 가볼까요?");
        assertThat(go).containsEntry("intent", "FOLLOW").containsEntry("reply", "좋아요. 같이 낚시하러 가요!");
        var order = inOrder(interactions);
        order.verify(interactions).pause(eq(op), eq(nahyun), eq(s), any(), any(), any());
        order.verify(interactions).propose(eq(op), eq(nahyun), eq(s), any(), any(), any(), isNull(), any());
        // 이미 따라오는 중: 새 동행을 만들지 않고, 활동 질문을 다시 받아도 동행은 그대로
        when(interactions.current(op, nahyun)).thenReturn(Map.of("id", UUID.randomUUID(), "status", "ACTIVE", "mode", "follow", "reply", ""));
        assertThat(say(op, s, "같이 가자")).containsEntry("reply", "좋아요. 같이 낚시하러 가요!");
        assertThat(say(op, s, "지금 뭐 하고 싶어요?")).containsEntry("reply", "전 낚시할래요!");
        verify(interactions, times(1)).propose(any(), any(), any(), any(), any(), any(), any(), any());
        verify(interactions, never()).cancel(any(), any(), any());
        verify(interactions, never()).cancelOpen(any(), any());
    }
    @Test void doNotFollowNeverStartsAFollow() {
        UUID s = open(op, nahyun);
        say(op, s, "뭐 하고 싶어요?");
        try { say(op, s, "따라오지 마"); } catch (ApiProblem ended) { /* 기존: 끝인사로 보고 헤어질 수 있다 */ }
        verify(interactions, never()).propose(any(), any(), any(), any(), any(), any(), any(), any());
        verify(interactions, never()).pause(any(), any(), any(), any(), any(), any());
    }
    @Test void farewellStillEndsTheFollowAndResetsTheDemoChoice() {
        UUID s = open(op, nahyun);
        say(op, s, "뭐 할래요?");assertThat(interview.choseFishing(nahyun)).isTrue();
        assertThat(say(op, s, "잘 가")).containsEntry("ended", true);
        verify(interactions).cancelOpen(op, nahyun);
        assertThat(interview.choseFishing(nahyun)).isFalse();
    }
    @Test void fixedAnswersDoNotNeedTheModelOrTheResidentsDuty() {
        when(interactions.pause(any(), any(), any(), any(), any(), any())).thenThrow(new ApiProblem(409, "RUNNER_UNAVAILABLE", "지금은 함께 움직이기 어려워요."));
        when(model.answer(anyString(), anyString(), anyList(), anyBoolean())).thenThrow(new IllegalStateException("relay down"));
        UUID s = open(op, nahyun);
        assertThat(say(op, s, "자기소개해주세요")).containsEntry("reply", "나현입니다!");
        verifyNoInteractions(model);
    }
    // 2026-11-20: 정해진 질문 뒤의 다른 말("매웠어요?")에도 나현은 답하지 않는다 (모델도 부르지 않음)
    @Test void anOrdinaryFollowUpGetsNoAnswerFromNahyun() {
        UUID s = open(op, nahyun);
        say(op, s, "어제 뭐 드셨어요?");
        var followUp = say(op, s, "매웠어요?");
        assertThat(followUp).containsEntry("reply", "").containsEntry("by", "silent").containsEntry("silent", true);
        verifyNoInteractions(model);
        verify(island, times(1)).conversationSay(any(), any(), any(), eq(true), any(), any());
        verify(island).conversationSay(any(), any(), any(), eq(true), eq("마라탕 먹었어요!"), any());
    }
    Island.ConversationVehicle car(boolean driving) { return new Island.ConversationVehicle(op, "m" + op, "c-op", "world", 0, 0, 0, UUID.randomUUID(), null, false, driving, driving, null, op, List.of()); }
    @Test void theRideIsAskedOncePerDriveOnlyAfterDepartureAndLeftToTheDriversAcceptCard() throws Exception {
        when(interactions.proposeVehicle(any(), any(), any(), any(), any(), any(), any(), any(), any())).thenReturn(Map.of("id", UUID.randomUUID(), "status", "PROPOSED", "mode", "ride_user_driver"));
        when(island.conversationVehicle(op)).thenReturn(car(true));
        UUID s = open(op, nahyun);
        Thread.sleep(AgentConversation.AUTO_RIDE_AFTER_MS + 200);
        assertThat(service.keepalive(op, new AgentConversation.Close(s))).as("출발 전에는 태우지 않음").doesNotContainKey("notice");
        verify(interactions, never()).proposeVehicle(any(), any(), any(), any(), any(), any(), any(), any(), any());
        say(op, s, "뭐 하고 싶어요?");say(op, s, "출발할까요?");
        service.keepalive(op, new AgentConversation.Close(s));
        Thread.sleep(AgentConversation.AUTO_RIDE_AFTER_MS + 200);
        assertThat(service.keepalive(op, new AgentConversation.Close(s))).doesNotContainKey("notice"); // 2026-11-20: 알림은 운전자 화면의 동승 요청 카드(수락 · 거절)
        assertThat(service.keepalive(op, new AgentConversation.Close(s))).as("같은 탑승에 두 번 알리지 않음").doesNotContainKey("notice");
        verify(interactions, times(1)).proposeVehicle(eq(op), eq(nahyun), eq(s), any(), any(), any(), isNull(), eq("agent_passenger"), any());
        // 내렸다가 다시 타면 다시 한 번
        when(island.conversationVehicle(op)).thenReturn(car(false));service.keepalive(op, new AgentConversation.Close(s));
        when(island.conversationVehicle(op)).thenReturn(car(true));service.keepalive(op, new AgentConversation.Close(s));
        Thread.sleep(AgentConversation.AUTO_RIDE_AFTER_MS + 200);
        assertThat(service.keepalive(op, new AgentConversation.Close(s))).doesNotContainKey("notice"); // 2026-11-20: 알림은 운전자 화면의 동승 요청 카드(수락 · 거절)
        // 이미 타고 있으면 새 요청 · 알림 없음
        when(interactions.current(op, nahyun)).thenReturn(Map.of("id", UUID.randomUUID(), "status", "ACTIVE", "mode", "ride_user_driver"));
        when(island.conversationVehicle(op)).thenReturn(car(false));service.keepalive(op, new AgentConversation.Close(s));
        when(island.conversationVehicle(op)).thenReturn(car(true));service.keepalive(op, new AgentConversation.Close(s));
        Thread.sleep(AgentConversation.AUTO_RIDE_AFTER_MS + 200);
        assertThat(service.keepalive(op, new AgentConversation.Close(s))).doesNotContainKey("notice");
        verify(interactions, times(2)).proposeVehicle(any(), any(), any(), any(), any(), any(), any(), any(), any());
    }
    @Test void aRefusedBoardingIsNotAnnounced() throws Exception {
        when(interactions.proposeVehicle(any(), any(), any(), any(), any(), any(), any(), any(), any())).thenThrow(new ApiProblem(409, "VEHICLE_FULL", "자리가 꽉 찼어요."));
        when(island.conversationVehicle(op)).thenReturn(car(true));
        UUID s = open(op, nahyun);
        say(op, s, "같이 가자");
        service.keepalive(op, new AgentConversation.Close(s));
        Thread.sleep(AgentConversation.AUTO_RIDE_AFTER_MS + 200);
        assertThat(service.keepalive(op, new AgentConversation.Close(s))).doesNotContainKey("notice");
    }
    void follow() { service.startScriptedFollow(op, nahyun, true); }
    @Test void theFollowedOperatorsBragMakesNahyunShowHerOwnLatestFishOnceWithoutAWord() {
        Map<String,Object> carp = new LinkedHashMap<>(Map.of("id", UUID.randomUUID(), "name", "붕어", "lengthCm", 31));
        interview.fish = carp;
        UUID fish = UUID.randomUUID();
        service.reactToFishShow(op, fish);
        waitForReplies();
        verify(island, never()).showFish(any(), any()); // 따라오지 않으면 반응 없음
        follow();
        service.reactToFishShow(op, fish);
        service.reactToFishShow(op, fish); // 같은 자랑의 재전달
        waitForReplies();
        verify(island, times(1)).showFish(nahyun, carp);
        verify(island, never()).conversationSay(any(), any(), any(), eq(true), any(), any()); // 2026-11-20: 대사 없음
        service.reactToFishShow(op, UUID.randomUUID()); // 다른 물고기 자랑 = 새 자랑
        waitForReplies();
        verify(island, times(2)).showFish(nahyun, carp);
    }
    @Test void anAutomaticCatchShowcaseNeverMakesNahyunReact() {
        interview.fish = new LinkedHashMap<>(Map.of("id", UUID.randomUUID(), "name", "누치"));
        follow();
        service.onFishShown(new com.ssafy.seoulisland.fishing.FishShown(op, UUID.randomUUID(), false));
        service.onFishShown(new com.ssafy.seoulisland.fishing.FishShown(human, UUID.randomUUID(), false));
        waitForReplies();
        verify(island, never()).showFish(any(), any());
        verify(island, never()).conversationSay(any(), any(), any(), eq(true), any(), any());
    }
    /** 자랑은 FISH_SHOW_REPLY_DELAY_MS 뒤 다른 스레드에서 한다 (mockito timeout 검증은 그동안 다른 스레드의 mock 호출을 막으므로 그냥 기다린다). */
    static void waitForReplies() { try { Thread.sleep(AgentConversation.FISH_SHOW_REPLY_DELAY_MS + 800); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }
    @Test void withoutAFishNahyunDoesNothing() {
        follow();
        interview.fish = null;
        service.reactToFishShow(op, UUID.randomUUID());
        waitForReplies();
        verify(island, never()).conversationSay(any(), any(), any(), eq(true), any(), any());
        verify(island, never()).showFish(any(), any());
    }
    @Test void nahyunsOwnOrOthersBragsDoNotTriggerHerBrag() throws Exception {
        interview.fish = new LinkedHashMap<>(Map.of("id", UUID.randomUUID(), "name", "붕어"));
        service.reactToFishShow(nahyun, UUID.randomUUID());
        service.reactToFishShow(human, UUID.randomUUID());
        Thread.sleep(AgentConversation.FISH_SHOW_REPLY_DELAY_MS + 500);
        verify(island, never()).showFish(any(), any());
        verify(island, never()).conversationSay(any(), any(), any(), eq(true), any(), any());
    }
    @Test void aShowThatTheIslandRefusesIsNotSaid() throws Exception {
        follow();
        interview.fish = new LinkedHashMap<>(Map.of("id", UUID.randomUUID(), "name", "붕어"));
        doThrow(new ApiProblem(429, "FISH_SHOW_BUSY", "잠시 뒤")).when(island).showFish(any(), any());
        service.reactToFishShow(op, UUID.randomUUID());
        Thread.sleep(AgentConversation.FISH_SHOW_REPLY_DELAY_MS + 800);
        verify(island, never()).conversationSay(any(), any(), any(), eq(true), any(), any());
    }
    @Test void withNoOperatorConfiguredAnyoneCanInterviewNahyunButHerOwnBragDoesNothing() throws Exception {
        service.interview(interview = new Interview(true, ""));
        UUID s = open(human, nahyun);
        assertThat(say(human, s, "이름이 뭐예요?")).containsEntry("reply", "나현입니다!");
        assertThat(service.address(op, new AgentConversation.Address("여러분 어제 뭐 먹었어요?"))).as("따라오지 않는 나현은 답하지 않음").containsEntry("handled", false);
        interview.fish = new LinkedHashMap<>(Map.of("id", UUID.randomUUID(), "name", "붕어"));
        service.reactToFishShow(nahyun, UUID.randomUUID());
        Thread.sleep(AgentConversation.FISH_SHOW_REPLY_DELAY_MS + 500);
        verify(island, never()).showFish(any(), any());
    }
}
