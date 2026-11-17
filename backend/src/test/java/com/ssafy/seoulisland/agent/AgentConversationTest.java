package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.Island.ConversationResident;
import com.ssafy.seoulisland.property.PropertyVisits;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.json.JsonMapper;

class AgentConversationTest {
    @Test void presentationDialogueAnswersMealAndUnknownWordsNeverReachTheModel(){
        service.demoDialogue(new AgentDemoDialogue(true));UUID session=open(u,a);
        var meal=service.turn(u,new AgentConversation.Turn(session,UUID.randomUUID(),"밥먹었어?"));
        assertThat(meal).containsEntry("by","demo-template").containsEntry("intent","MEAL");
        assertThat(meal.get("reply").toString()).doesNotContain("같이 가요","무슨 얘기");
        var unknown=service.turn(u,new AgentConversation.Turn(session,UUID.randomUUID(),"양자역학 설명해 줘"));
        assertThat(unknown).containsEntry("silent",true).containsEntry("reply","");
        verifyNoInteractions(model);verify(island,times(1)).conversationSay(any(),any(),any(),eq(true),any(),any());
    }
    @Test void givenNameSwitchesTheSelectedAgentAndAnAbsentNameReleasesTheEarlierFollow(){
        var interactions=enabledInteractions();service.demoDialogue(new AgentDemoDialogue(true));
        present.set(List.of(resident(u,"다영","world",0,"u1"),resident(a,"신예지","world",2,"a1"),resident(b,"김은혜","world",3,"b1")));
        assertThat(service.address(u,new AgentConversation.Address("예지야"))).containsEntry("playerId",a);
        assertThat(service.address(u,new AgentConversation.Address("은혜야"))).containsEntry("playerId",b);
        assertThat(service.partnerOf(u)).isEqualTo(b);verify(interactions).cancelOthers(u,b);
        assertThat(service.address(u,new AgentConversation.Address("민수야"))).containsEntry("handled",true).containsEntry("ended",true);
        assertThat(service.partnerOf(u)).isNull();verify(interactions).cancelOpen(u,b);
        verify(island,never()).conversationSay(any(),any(),any(),eq(true),any(),any());
    }
    @Test void presentationOpenStartsFollowWithoutASecondConfirmation(){
        var interactions=enabledInteractions();service.demoDialogue(new AgentDemoDialogue(true));open(u,a);
        verify(interactions).propose(eq(u),eq(a),any(),any(),any(),any(),isNull(),any());
        verify(interactions,never()).pause(any(),any(),any(),any(),any(),any());
    }
    @Test void anUntargetedRecruitmentSelectsOnlyOneResidentAndStartsTheirConversation(){
        service.demoDialogue(new AgentDemoDialogue(true));
        assertThat(service.address(u,new AgentConversation.Address("카지노 할 사람!"))).containsEntry("handled",true).containsEntry("playerId",a);
        assertThat(service.partnerOf(u)).isEqualTo(a);
        assertThat(service.address(v,new AgentConversation.Address("낚시할 사람!"))).containsEntry("handled",true).containsEntry("playerId",b);
    }
    @Test void presentationNegationAndReportedInvitationsNeverExecuteACompanionAction(){
        var interactions=enabledInteractions();service.demoDialogue(new AgentDemoDialogue(true));UUID session=open(u,a);clearInvocations(interactions);
        for(String text:List.of("같이 낚시하자고 했어","같이 낚시 안 할래","같이 게임하지 마","같이 가자고 했어")){
            assertThat(service.turn(u,new AgentConversation.Turn(session,UUID.randomUUID(),text))).as(text).containsEntry("silent",true).containsEntry("reply","");
        }
        verify(interactions,never()).propose(any(),any(),any(),any(),any(),any(),any(),any());
        verify(interactions,never()).proposeVehicle(any(),any(),any(),any(),any(),any(),any(),anyString(),any());
        verifyNoInteractions(model);
    }
    final UUID u=UUID.randomUUID(),v=UUID.randomUUID(),a=UUID.randomUUID(),b=UUID.randomUUID();
    final Island island=mock(Island.class);
    final AgentAccounts accounts=mock(AgentAccounts.class);
    final AgentChatTurns turns=mock(AgentChatTurns.class);
    final AgentConversationModel model=mock(AgentConversationModel.class);
    final AgentConversationKnowledge knowledge=mock(AgentConversationKnowledge.class);
    final PropertyVisits visits=mock(PropertyVisits.class);
    final AtomicReference<List<ConversationResident>> present=new AtomicReference<>();
    AgentConversation service;
    ConversationResident resident(UUID id,String name,String place,double x,String connection){return new ConversationResident(id,"m"+id,name,place,x,0,connection);}
    @BeforeEach void setup() {
        present.set(List.of(resident(u,"다영","world",0,"u1"),resident(v,"주현","world",1,"v1"),resident(a,"신일","world",2,"a1"),resident(b,"세연","world",3,"b1")));
        when(island.conversationResidents()).thenAnswer(i -> present.get());
        when(island.conversationAllowed(any())).thenReturn(true);
        when(island.conversationSay(any(),any(),any(),anyBoolean(),any(),any())).thenReturn(true);
        when(accounts.isAgent(any())).thenAnswer(i -> Set.of(a,b).contains(i.getArgument(0)));
        when(accounts.agentIdsAmong(any())).thenReturn(Set.of(a,b));
        when(turns.relation(any(),any(),anyBoolean())).thenReturn(new AgentChatTurns.Relation("stranger","polite"));
        service=new AgentConversation(island,accounts,turns,visits,model,mock(JdbcClient.class),JsonMapper.builder().build(),knowledge,mock(AgentInteractions.class));
    }
    UUID open(UUID user,UUID agent){return (UUID)service.open(user,new AgentConversation.Open(agent)).get("sessionId");}
    void useModelFixture() {
        var db=mock(JdbcClient.class,RETURNS_DEEP_STUBS);
        when(db.sql(anyString()).param(any()).query(String.class).optional()).thenReturn(Optional.of("{}"));
        service=new AgentConversation(island,accounts,turns,visits,model,db,JsonMapper.builder().build(),knowledge,mock(AgentInteractions.class));
    }
    @Test void theLatestCallerTakesTheResidentOverAndRepeatedSelectionIsIdempotent(){
        UUID s=open(u,a);assertThat(open(u,a)).isEqualTo(s);
        UUID taken=open(v,a);assertThat(taken).isNotEqualTo(s);
        assertThat(service.partnerOf(v)).isEqualTo(a);assertThat(service.partnerOf(u)).as("the earlier caller lets go").isNull();
        assertThatThrownBy(()->service.keepalive(u,new AgentConversation.Close(s))).hasMessageContaining("다른 분이 불러서");
        assertThatThrownBy(()->service.keepalive(u,new AgentConversation.Close(s))).as("told once").hasMessageContaining("다시 선택");
        // a late goodbye or close from the earlier caller cannot undo the new conversation
        service.close(u,new AgentConversation.Close(s));
        assertThatThrownBy(()->service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"잘 가"))).hasMessageContaining("다시 선택");
        assertThat(service.partnerOf(v)).isEqualTo(a);
        assertThat(service.keepalive(v,new AgentConversation.Close(taken))).containsEntry("sessionId",taken);
    }
    @Test void aTakeoverCancelsTheEarlierCallersPlansWithThatResident(){
        var interactions=enabledInteractions();UUID s=open(u,a);
        UUID taken=open(v,a);
        verify(interactions).cancelPending(u,s);verify(interactions).cancelOpen(u,a);
        verify(interactions,never()).cancelOpen(eq(v),any());verify(interactions).cancelOthers(v,a);
        assertThat(taken).isNotNull();
        // the new caller's call waits quietly while the earlier plan is still stopping (no "busy" notice)
        when(interactions.current(v,a)).thenReturn(null);
        when(interactions.pause(eq(v),eq(a),any(),any(),any(),any())).thenThrow(new com.ssafy.seoulisland.mvp.ApiProblem(409,AgentInteractions.HANDOFF,"잠깐만요, 금방 갈게요."));
        assertThat(service.keepalive(v,new AgentConversation.Close(taken))).doesNotContainKey("pauseError");
    }
    @Test void ongoingConversationHasNoTurnQuotaAndStillRejectsOldDuplicateRequests(){
        UUID s=open(u,a),first=UUID.randomUUID();
        service.turn(u,new AgentConversation.Turn(s,first,"안녕"));
        for(int i=0;i<513;i++)service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"안녕"));
        assertThat(open(u,a)).isEqualTo(s);
        assertThatThrownBy(()->service.turn(u,new AgentConversation.Turn(s,first,"안녕"))).hasMessageContaining("지난 요청");
        verify(island,times(1028)).conversationSay(any(),any(),any(),anyBoolean(),any(),any());
    }
    @Test void theCompanionSaysCuteWhenItsUserShowsAFish(){
        service.demoDialogue(new AgentDemoDialogue(true));open(u,a);
        service.reactToFishShow(u);
        verify(island,timeout(3000)).conversationSay(any(),argThat(r->r.playerId().equals(a)),any(),eq(true),eq("오 ㅋㅋ 귀엽다"),isNull());
    }
    @Test void aFishShowWithoutCompanionOrDemoSaysNothing() throws Exception {
        service.reactToFishShow(u); // no conversation
        open(v,a);service.reactToFishShow(v); // demo off
        Thread.sleep(AgentConversation.FISH_SHOW_REPLY_DELAY_MS+500);
        verify(island,never()).conversationSay(any(),any(),any(),eq(true),eq("오 ㅋㅋ 귀엽다"),any());
    }
    @Test void demoFarewellAndDoubleClickStopLeaveDistinctReasonsBeforeTheSessionCancel(){
        var interactions=enabledInteractions();when(interactions.demo()).thenReturn(true);service.demoDialogue(new AgentDemoDialogue(true));
        UUID s=open(u,a);
        assertThat(service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"잘 가"))).containsEntry("ended",true);
        var order=inOrder(interactions);
        order.verify(interactions).cancelOpen(u,a,AgentInteractions.FAREWELL);
        order.verify(interactions).cancelPending(eq(u),eq(s));
        UUID again=open(u,a);clearInvocations(interactions);
        service.close(u,new AgentConversation.Close(again,true,true));
        order=inOrder(interactions);
        order.verify(interactions).cancelOpen(u,a,AgentInteractions.RELEASED);
        order.verify(interactions).cancelPending(eq(u),eq(again));
    }
    @Test void farewellEndsOnlyExplicitClosingAndReleasesTheResident(){
        UUID s=open(u,a);
        assertThat(service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"안녕"))).doesNotContainKey("ended");
        assertThat(service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"잘 가"))).containsEntry("ended",true);
        assertThat(open(v,a)).isNotNull();
        assertThat(AgentConversationIntent.farewell("알았어",List.of("상대: 질문","나: 대답"))).isFalse();
        assertThat(AgentConversationIntent.farewell("그래 알았어",List.of("상대: 질문","나: 대답"))).isTrue();
        assertThat(AgentConversationIntent.farewell("그래 알았어",List.of("상대: 질문","나: 같이 갈까요?"))).isFalse();
    }
    @Test void farewellCancellationNeverHoldsTheConversationMonitor() throws Exception {
        var interactions=mock(AgentInteractions.class);when(interactions.enabled()).thenReturn(true);
        service=new AgentConversation(island,accounts,turns,visits,model,mock(JdbcClient.class),JsonMapper.builder().build(),knowledge,interactions);
        UUID session=open(u,a);ExecutorService executor=Executors.newSingleThreadExecutor();
        try{
            doAnswer(call->{assertThat(executor.submit(()->service.pendingCurrent(u,session,a)).get(1,TimeUnit.SECONDS)).isFalse();return null;})
                    .when(interactions).cancelPending(u,session);
            assertThat(service.turn(u,new AgentConversation.Turn(session,UUID.randomUUID(),"잘 가"))).containsEntry("ended",true);
            verify(interactions).cancelPending(u,session);
        }finally{executor.shutdownNow();}
    }
    @Test void recentContextBelongsOnlyToItsUserAndTarget() throws Exception {
        useModelFixture();UUID first=open(u,a),other=open(v,b);
        service.turn(u,new AgentConversation.Turn(first,UUID.randomUUID(),"안녕 A의 이야기"));
        service.turn(v,new AgentConversation.Turn(other,UUID.randomUUID(),"안녕 B의 이야기"));
        Thread.sleep(710);
        doAnswer(call -> {
            List<String> recent=call.getArgument(2);
            assertThat(recent).anyMatch(line -> line.contains("A의 이야기")).noneMatch(line -> line.contains("B의 이야기"));
            return new AgentConversationModel.Answer("어느 쪽을 말하는 거예요?","CLARIFY",null);
        }).when(model).answer(anyString(),anyString(),anyList(),anyBoolean());
        assertThat(service.turn(u,new AgentConversation.Turn(first,UUID.randomUUID(),"이것은 어떻게 생각해?")))
                .containsEntry("intent","CLARIFY").containsEntry("state","NEEDS_CONFIRMATION");
        service.close(v,new AgentConversation.Close(other));UUID switched=open(u,b);Thread.sleep(710);
        doAnswer(call -> {
            assertThat((List<?>)call.getArgument(2)).isEmpty();
            return new AgentConversationModel.Answer("듣고 있어요.","CHAT",null);
        }).when(model).answer(anyString(),anyString(),anyList(),anyBoolean());
        service.turn(u,new AgentConversation.Turn(switched,UUID.randomUUID(),"이런 색은 어떻게 생각해?"));
    }
    @Test void modelFailureAnswersWithANaturalLineAndDoesNotBlockOtherConversations() throws Exception {
        useModelFixture();UUID first=open(u,a),other=open(v,b);
        when(model.answer(anyString(),anyString(),anyList(),anyBoolean())).thenReturn(new AgentConversationModel.Answer(null,null,"MODEL_TIMEOUT"));
        var failed=service.turn(u,new AgentConversation.Turn(first,UUID.randomUUID(),"오늘 날씨 어때?"));
        assertThat(failed).containsEntry("by","fallback").containsEntry("intent","CHAT");
        assertThat(failed.get("reply").toString()).endsWith("요.").doesNotContain("다시","늦어","바빠");
        assertThat(service.turn(v,new AgentConversation.Turn(other,UUID.randomUUID(),"안녕"))).containsEntry("by","prepared");
        Thread.sleep(710);
        assertThat(service.turn(v,new AgentConversation.Turn(other,UUID.randomUUID(),"이 색은 어때?"))).containsEntry("by","fallback");
        verify(model,times(2)).answer(anyString(),anyString(),anyList(),anyBoolean());
        // a thrown model failure is a reply too, and the next message is answered by the model again
        when(model.answer(anyString(),anyString(),anyList(),anyBoolean())).thenThrow(new IllegalStateException("broken")).thenReturn(new AgentConversationModel.Answer("네, 좋아요.","CHAT",null));
        assertThat(service.turn(u,new AgentConversation.Turn(first,UUID.randomUUID(),"이건 어때?"))).containsEntry("by","fallback");
        assertThat(service.turn(u,new AgentConversation.Turn(first,UUID.randomUUID(),"그럼 저건?"))).containsEntry("reply","네, 좋아요.").containsEntry("by","model-generated");
    }
    @Test void preparedIntentsNeverExecuteAndDeduplicate() {
        UUID session=open(u,a),request=UUID.randomUUID();var turn=new AgentConversation.Turn(session,request,"같이 ㄱ?");
        var first=service.turn(u,turn);assertThat(first).containsEntry("intent","FOLLOW").containsEntry("state","UNAVAILABLE").containsEntry("by","prepared");
        assertThat(first.get("reply").toString()).doesNotContain("따라갈게","같이 가자");
        assertThat(service.turn(u,turn)).isSameAs(first);
        verify(island,times(2)).conversationSay(any(),any(),any(),anyBoolean(),any(),any());verifyNoInteractions(model);
        assertThatThrownBy(() -> service.turn(u,new AgentConversation.Turn(session,request,"같이 타자"))).hasMessageContaining("이미 보낸");
    }
    @Test void targetIdentityDistanceSpaceAndMuteEnforced() {
        assertThatThrownBy(() -> open(u,v)).hasMessageContaining("AI");
        present.set(List.of(resident(u,"다영","world",0,"u1"),resident(a,"신일","world",100,"a1")));
        assertThat(open(u,a)).isNotNull();
        present.set(List.of(resident(u,"다영","space:"+b,0,"u1"),resident(a,"신일","space:"+b,2,"a1")));
        assertThatThrownBy(() -> open(u,a)).hasMessageContaining("입장");
        when(visits.present(any(),any())).thenReturn(true);assertThat(open(u,a)).isNotNull();
        when(island.conversationAllowed(u)).thenReturn(false);assertThatThrownBy(() -> open(u,a)).hasMessageContaining("대화할 수");
        when(island.conversationAllowed(u)).thenReturn(true);when(island.conversationAllowed(a)).thenReturn(false);
        assertThatThrownBy(() -> open(u,a)).hasMessageContaining("대화할 수");
    }
    @Test void namesAreVocativesAndAmbiguousNamesDoNotPickAnAgent() {
        assertThat(service.address(u,new AgentConversation.Address("신일이가 말했다"))).containsEntry("handled",false);
        assertThat(service.address(u,new AgentConversation.Address("신일아 안녕"))).containsEntry("playerId",a);
        assertThatThrownBy(() -> service.address(u,new AgentConversation.Address("신일 세연 뭐해?"))).hasMessageContaining("한 명");
    }
    @Test void unseenAgentsCannotHijackOrdinaryPublicChatByName() {
        present.set(List.of(resident(u,"다영","world",0,"u1"),resident(a,"신일","world",100,"a1"),resident(b,"세연","space:"+UUID.randomUUID(),0,"b1")));
        assertThat(service.address(u,new AgentConversation.Address("신일아 안녕"))).containsEntry("handled",true);
        assertThat(service.address(u,new AgentConversation.Address("세연아 안녕"))).containsEntry("handled",false);
    }
    @Test void userAndAgentSessionsDoNotMixOrSurviveReconnect() {
        UUID old=open(u,a);service.close(u,new AgentConversation.Close(old));UUID other=open(v,a),next=open(u,b);
        assertThatThrownBy(() -> service.turn(u,new AgentConversation.Turn(old,UUID.randomUUID(),"안녕"))).hasMessageContaining("다시 선택");
        assertThatThrownBy(() -> service.turn(v,new AgentConversation.Turn(next,UUID.randomUUID(),"안녕"))).hasMessageContaining("다시 선택");
        service.close(u,new AgentConversation.Close(old));assertThat(service.turn(u,new AgentConversation.Turn(next,UUID.randomUUID(),"안녕"))).containsEntry("targetId",b);
        present.set(List.of(resident(v,"주현","world",1,"v2"),resident(a,"신일","world",2,"a1")));
        assertThatThrownBy(() -> service.turn(v,new AgentConversation.Turn(other,UUID.randomUUID(),"안녕"))).hasMessageContaining("다시 선택");
    }
    @Test void contextSwitchDuringModelResponseCannotPublish() throws Exception {
        // No DB access is needed for a missing card; mock the fluent query used for persona.
        var db=mock(JdbcClient.class,RETURNS_DEEP_STUBS);
        when(db.sql(anyString()).param(any()).query(String.class).optional()).thenReturn(Optional.of("{}"));
        service=new AgentConversation(island,accounts,turns,visits,model,db,JsonMapper.builder().build(),knowledge,mock(AgentInteractions.class));
        CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        when(model.answer(anyString(),anyString(),anyList(),anyBoolean())).thenAnswer(i -> {entered.countDown();release.await(3,TimeUnit.SECONDS);return new AgentConversationModel.Answer("그 생각도 괜찮네요.","CHAT",null);});
        UUID s=open(u,a);ExecutorService executor=Executors.newSingleThreadExecutor();
        try {
            Future<?> request=executor.submit(() -> service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"색은 어떻게 골라?")));
            assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();open(u,b);release.countDown();
            assertThatThrownBy(request::get).hasCauseInstanceOf(com.ssafy.seoulisland.mvp.ApiProblem.class);
            verify(island,never()).conversationSay(any(),any(),any(),eq(true),any(),any());
        } finally {release.countDown();executor.shutdownNow();}
    }
    @Test void synonymsNegationAndPassengerRoles() {
        for(String line:List.of("같이 갈래?","같이 가자","같이 ㄱ?","너도 올래?","따라와")) assertThat(AgentConversationIntent.of(line).intent()).as(line).isEqualTo("FOLLOW");
        for(String line:List.of("같이 가지 말자","아니 가지 마","따라오지 마","됐어")) assertThat(AgentConversationIntent.of(line).intent()).isEqualTo("CANCEL");
        assertThat(AgentConversationIntent.of("내가 탈게").role()).isEqualTo("user_passenger");
        assertThat(AgentConversationIntent.of("내 차 타").role()).isEqualTo("agent_passenger");
        assertThat(AgentConversationIntent.of("같이 타자").role()).isEqualTo("unspecified");
        for(String line:List.of("지금 뭐해?","네 집은 어디에 있어?"))assertThat(AgentConversationIntent.of(line).intent()).isEqualTo("UNSUPPORTED");
        for(String line:List.of("물고기 몇 마리 잡았어?","코인 얼마나 모았어?","친구 누구 있어요?","지금 어디야?"))assertThat(AgentConversationIntent.of(line).intent()).as(line).isEqualTo("UNSUPPORTED");
        for(String line:List.of("뭐 먹었어?","오늘 날씨 어때?","기분 어때요?","물고기 좋아해?","왜?"))assertThat(AgentConversationIntent.of(line).intent()).as(line).isEqualTo("CHAT");
        assertThat(AgentConversationIntent.of("같이 낚시하자").activity()).isEqualTo("fishing");
        assertThat(AgentConversationIntent.of("내 집으로 가자").intent()).isEqualTo("DESTINATION");
    }
    @Test void blockedKnowledgeDoesNotBlockOtherUsersAndRechecksSessionBeforeWriting() throws Exception {
        useModelFixture();CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
        java.util.concurrent.atomic.AtomicInteger writes=new java.util.concurrent.atomic.AtomicInteger();
        when(knowledge.supports(anyString())).thenReturn(true);when(knowledge.mutates(anyString())).thenReturn(true);
        when(knowledge.answer(any(),any(),any(),anyString(),anyBoolean(),anyString(),anyInt(),anyString(),any())).thenAnswer(call->{
            entered.countDown();release.await(3,TimeUnit.SECONDS);
            ((Runnable)call.getArgument(8)).run();writes.incrementAndGet();
            return new AgentConversationKnowledge.Answer("기억했어요.","MEMORY_WRITE","claim","user_statement");
        });
        UUID s=open(u,a);ExecutorService executor=Executors.newSingleThreadExecutor();
        try {
            Future<?> pending=executor.submit(()->service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"내 이름은 다영이야")));
            assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
            org.junit.jupiter.api.Assertions.assertTimeoutPreemptively(java.time.Duration.ofSeconds(1),()->{UUID other=open(v,b);service.close(v,new AgentConversation.Close(other));});
            open(u,b);release.countDown();assertThatThrownBy(pending::get).hasCauseInstanceOf(com.ssafy.seoulisland.mvp.ApiProblem.class);
            assertThat(writes).hasValue(0);verify(island,never()).conversationSay(any(),any(),any(),eq(true),any(),any());
        } finally {release.countDown();executor.shutdownNow();}
    }
    void replyDelay(long min,long max){
        org.springframework.test.util.ReflectionTestUtils.setField(service,"replyDelayMinMs",min);
        org.springframework.test.util.ReflectionTestUtils.setField(service,"replyDelayMaxMs",max);
    }
    List<String> agentLines(){
        var line=org.mockito.ArgumentCaptor.forClass(String.class);
        verify(island,atLeast(0)).conversationSay(any(),any(),any(),eq(true),line.capture(),any());return line.getAllValues();
    }
    @Test void userLineIsPublicAtOnceAndReplyFollowsAfterTheDelayForEveryone() throws Exception {
        replyDelay(400,400);UUID s=open(u,a),request=UUID.randomUUID();
        long sent=System.currentTimeMillis();
        var result=service.turn(u,new AgentConversation.Turn(s,request,"같이 ㄱ?"));
        assertThat(System.currentTimeMillis()-sent).as("the request does not wait for the artificial delay").isLessThan(350);
        verify(island).conversationSay(any(),any(),eq(request),eq(false),eq("같이 ㄱ?"),isNull());
        verify(island,never()).conversationSay(any(),any(),any(),eq(true),any(),any());
        assertThat((Long)result.get("replyDelayMs")).isGreaterThanOrEqualTo(400L);
        verify(island,timeout(2000)).conversationSay(any(),any(),eq(request),eq(true),eq(result.get("reply").toString()),eq(request));
    }
    @Test void replyWaitsAtLeastTheMinimumAndAtMostTheMaximumOrUntilReady() throws Exception {
        replyDelay(5000,10000);UUID s=open(u,a);
        for(int i=0;i<5;i++){
            var result=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"같이 ㄱ?"));
            assertThat((Long)result.get("replyDelayMs")).isBetween(5000L,10000L+AgentConversation.ORDER_GAP_MS*5+50);
        }
        useModelFixture();replyDelay(0,0);s=open(u,a);
        when(model.answer(anyString(),anyString(),anyList(),anyBoolean())).thenAnswer(i->{Thread.sleep(150);return new AgentConversationModel.Answer("그거 좋네요.","CHAT",null);});
        var slow=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"이 색 어때?"));
        assertThat((Long)slow.get("replyDelayMs")).as("a slow answer is posted as soon as it is ready").isGreaterThanOrEqualTo(140L);
        verify(island).conversationSay(any(),any(),any(),eq(true),eq("그거 좋네요."),any());
    }
    @Test void switchingTargetOrClosingDuringTheDelayDropsTheLateReply() throws Exception {
        replyDelay(300,300);UUID s=open(u,a);
        service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"같이 ㄱ?"));
        open(u,b);Thread.sleep(600);
        verify(island,never()).conversationSay(any(),any(),any(),eq(true),any(),any());
        UUID t=open(u,a);service.turn(u,new AgentConversation.Turn(t,UUID.randomUUID(),"같이 ㄱ?"));
        service.close(u,new AgentConversation.Close(t));Thread.sleep(600);
        verify(island,never()).conversationSay(any(),any(),any(),eq(true),any(),any());
    }
    @Test void farewellPublishesOnlyTheUserLineEndsAndDropsWaitingReplies() throws Exception {
        replyDelay(300,300);UUID s=open(u,a);
        service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"같이 ㄱ?"));
        UUID bye=UUID.randomUUID();
        var ended=service.turn(u,new AgentConversation.Turn(s,bye,"빠이~"));
        assertThat(ended).containsEntry("ended",true).containsEntry("reply","");
        verify(island).conversationSay(any(),any(),eq(bye),eq(false),eq("빠이~"),isNull());
        Thread.sleep(600);verify(island,never()).conversationSay(any(),any(),any(),eq(true),any(),any());
        assertThat(open(v,a)).as("the resident is free again").isNotNull();
    }
    @Test void farewellWordsEndAndInvitationsDoNot() {
        for(String line:List.of("잘 가","잘가~","가라","빠이","바이","ㅂㅂ","ㅂㅇ","bye","Bye!","잘 있어","이제 가 봐","다음에 봐","나중에 봐요","또 보자","안녕히 계세요","그럼 안녕","수고했어"))
            assertThat(AgentConversationIntent.farewell(line,List.of())).as(line).isTrue();
        for(String line:List.of("같이 가","가자","같이 가자","어디 가?","가고 싶어","안녕","안녕하세요","잘 지내?","바이올린 좋아해","가라앉았어"))
            assertThat(AgentConversationIntent.farewell(line,List.of("상대: a","나: b"))).as(line).isFalse();
    }
    @Test void rapidMessagesAreAnsweredInOrderWithoutBusyErrors() throws Exception {
        useModelFixture();replyDelay(150,250);
        when(model.answer(anyString(),anyString(),anyList(),anyBoolean())).thenAnswer(i->new AgentConversationModel.Answer("답 "+i.getArgument(0),"CHAT",null));
        UUID s=open(u,a);ExecutorService pool=Executors.newFixedThreadPool(3);
        try{
            List<Future<Map<String,Object>>> sent=new ArrayList<>();
            for(String text:List.of("하나 어때?","둘 어때?","셋 어때?")){sent.add(pool.submit(()->service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),text))));Thread.sleep(30);}
            for(var f:sent)assertThat(f.get(3,TimeUnit.SECONDS)).containsKey("reply");
            verify(island,timeout(3000).times(3)).conversationSay(any(),any(),any(),eq(true),any(),any());
            assertThat(agentLines()).containsExactly("답 하나 어때?","답 둘 어때?","답 셋 어때?");
        }finally{pool.shutdownNow();}
    }
    @Test void pendingTurnsAreBoundedAndARetryNeverRepeatsTheUserLine() throws Exception {
        useModelFixture();CountDownLatch release=new CountDownLatch(1);
        when(model.answer(anyString(),anyString(),anyList(),anyBoolean())).thenAnswer(i->{release.await(5,TimeUnit.SECONDS);return new AgentConversationModel.Answer("응 좋아요.","CHAT",null);});
        UUID s=open(u,a),first=UUID.randomUUID();ExecutorService pool=Executors.newFixedThreadPool(AgentConversation.MAX_PENDING_TURNS);
        try{
            pool.submit(()->service.turn(u,new AgentConversation.Turn(s,first,"이 색 어때?")));
            verify(island,timeout(1000)).conversationSay(any(),any(),eq(first),eq(false),any(),any());
            assertThatThrownBy(()->service.turn(u,new AgentConversation.Turn(s,first,"이 색 어때?"))).hasMessageContaining("답하는 중");
            for(int i=1;i<AgentConversation.MAX_PENDING_TURNS;i++){String text="말 "+i+" 어때?";pool.submit(()->service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),text)));}
            verify(island,timeout(1000).times(AgentConversation.MAX_PENDING_TURNS)).conversationSay(any(),any(),any(),eq(false),any(),any());
            assertThatThrownBy(()->service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"넘친 말"))).hasMessageContaining("차례대로");
            release.countDown();
            verify(island,timeout(3000).times(AgentConversation.MAX_PENDING_TURNS)).conversationSay(any(),any(),any(),eq(true),any(),any());
            verify(island,times(1)).conversationSay(any(),any(),eq(first),eq(false),any(),any());
            assertThat(service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"이제 괜찮아?"))).containsKey("reply");
        }finally{release.countDown();pool.shutdownNow();}
    }
    @SuppressWarnings("unchecked")
    @Test void aFallbackReplyIsRememberedAndARetryOfTheSameRequestNeverRepeatsIt() {
        useModelFixture();UUID s=open(u,a),request=UUID.randomUUID();
        when(model.answer(anyString(),anyString(),anyList(),anyBoolean())).thenReturn(new AgentConversationModel.Answer(null,null,"MODEL_TIMEOUT"));
        var first=service.turn(u,new AgentConversation.Turn(s,request,"뭐 먹었어?"));
        assertThat(first).containsEntry("by","fallback");String said=first.get("reply").toString();
        assertThat(service.turn(u,new AgentConversation.Turn(s,request,"뭐 먹었어?"))).isSameAs(first);
        verify(island,times(1)).conversationSay(any(),any(),eq(request),eq(false),any(),any());
        verify(island,times(1)).conversationSay(any(),any(),eq(request),eq(true),eq(said),eq(request));
        // the follow-up "왜?" carries the fallback line as context
        doAnswer(call->{assertThat((List<String>)call.getArgument(2)).contains("상대: 뭐 먹었어?","나: "+said);return new AgentConversationModel.Answer("배가 고팠거든요.","CHAT",null);})
                .when(model).answer(eq("왜?"),anyString(),anyList(),anyBoolean());
        assertThat(service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"왜?"))).containsEntry("reply","배가 고팠거든요.");
    }
    @Test void nameQuestionsAnswerTheResidentThenTheUser() {
        UUID s=open(u,a);
        assertThat(service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"이름 뭐야?"))).containsEntry("reply","저는 신일이에요.").containsEntry("intent","SELF_NAME");
        assertThat(service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"아니 너 말고"))).containsEntry("reply","다영 님이잖아요.").containsEntry("intent","USER_NAME");
        when(knowledge.rememberedName(a,u)).thenReturn("민지");
        assertThat(service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"내 이름 뭐야?"))).containsEntry("reply","민지라고 알려 주셨잖아요.");
        when(turns.relation(any(),any(),anyBoolean())).thenReturn(new AgentChatTurns.Relation("friend","casual"));
        assertThat(service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"신일아 너 이름이 뭐야"))).as("close friends still hear polite speech").containsEntry("reply","저는 신일이에요.");
        verifyNoInteractions(model);
    }
    @Test void nameQuestionRecognisesSelfUserAndOtherPeople() {
        for(String line:List.of("이름 뭐야?","너 이름 뭐야?","이름이 뭐예요?","네 이름은 뭐니","너 누구야?","그럼 이름이 뭐야"))
            assertThat(AgentConversationIntent.nameQuestion(line,false)).as(line).isEqualTo("SELF");
        for(String line:List.of("내 이름 뭐야?","내 이름은?","내 이름 기억해?","내 이름"))
            assertThat(AgentConversationIntent.nameQuestion(line,false)).as(line).isEqualTo("USER");
        assertThat(AgentConversationIntent.nameQuestion("아니 너 말고",true)).isEqualTo("USER");
        assertThat(AgentConversationIntent.nameQuestion("아니 너 말고",false)).isNull();
        for(String line:List.of("민수 이름 뭐야?","주현이 이름이 뭐였지","내 이름은 다영이야","이름 예쁘다"))
            assertThat(AgentConversationIntent.nameQuestion(line,true)).as(line).isNull();
        assertThat(AgentConversationIntent.selfName("세연",false)).isEqualTo("나 세연이야!");
        assertThat(AgentConversationIntent.selfName("하나",true)).isEqualTo("저는 하나예요.");
        assertThat(AgentConversationIntent.userName("다영",false,false)).isEqualTo("너 다영이잖아!");
    }

    AgentInteractions enabledInteractions(){
        var interactions=mock(AgentInteractions.class);when(interactions.enabled()).thenReturn(true);
        when(interactions.propose(any(),any(),any(),any(),any(),any(),any(),any())).thenReturn(Map.of("id",UUID.randomUUID(),"reply","지금 갈게요.","state","PROPOSED","status","PROPOSED","mode","follow"));
        var db=mock(JdbcClient.class,RETURNS_DEEP_STUBS);
        when(db.sql(anyString()).param(any()).query(String.class).optional()).thenReturn(Optional.of("{}"));
        service=new AgentConversation(island,accounts,turns,visits,model,db,JsonMapper.builder().build(),knowledge,interactions);
        replyDelay(0,0);
        return interactions;
    }
    @Test void everydayFollowWordsAndCallsStartFollowingWithoutAskingBack() throws Exception {
        var interactions=enabledInteractions();UUID s=open(u,a);
        for(String line:List.of("같이 가자","나랑 가자","같이 ㄱㄱ","일로 와봐","이리 와","어디야 와")){
            var result=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),line));
            assertThat(result).as(line).containsEntry("intent","FOLLOW");
            assertThat(result.get("reply").toString()).as(line).doesNotContain("뜻인가요").isEqualTo("지금 갈게요.");
            Thread.sleep(710);
        }
        verify(interactions,times(6)).propose(eq(u),eq(a),eq(s),any(),any(),any(),isNull(),any());
        verifyNoInteractions(model);
    }
    @Test void modelFollowIsDoneNotAskedBackAndAlreadyFollowingGetsAShortYes() throws Exception {
        var interactions=enabledInteractions();UUID s=open(u,a);
        when(model.answer(anyString(),anyString(),anyList(),anyBoolean())).thenReturn(new AgentConversationModel.Answer("같이 가자는 뜻인가요?","FOLLOW",null));
        var heard=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"우리 저쪽까지 산책 좀 할까"));
        assertThat(heard).containsEntry("intent","FOLLOW").containsEntry("by","interaction-prepared");
        assertThat(heard.get("reply").toString()).doesNotContain("뜻인가요");
        verify(interactions).propose(eq(u),eq(a),eq(s),any(),any(),any(),isNull(),any());
        Thread.sleep(710);
        when(interactions.current(u,a)).thenReturn(Map.of("status","ACTIVE","mode","follow"));
        var again=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"같이 가자"));
        assertThat(again.get("reply")).isEqualTo("네, 같이 가요.");
        verify(interactions,times(1)).propose(any(),any(),any(),any(),any(),any(),any(),any());
    }
    @Test void stopFollowWordsEndTheConversationSilentlyAndCancelEverythingWithThatResident(){
        for(String line:List.of("헤어지자","그만 따라와","따라오지 마","동행 취소","이제 가 봐")){
            var interactions=enabledInteractions();UUID s=open(u,a);
            var ended=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),line));
            assertThat(ended).as(line).containsEntry("ended",true).containsEntry("reply","");
            verify(interactions).cancelPending(u,s);verify(interactions).cancelOpen(u,a);
            assertThatThrownBy(()->service.keepalive(u,new AgentConversation.Close(s))).as(line).hasMessageContaining("다시 선택");
        }
    }
    @Test void plainStopWordsDoNotCancelTheCallItself() throws Exception {
        var interactions=enabledInteractions();UUID s=open(u,a);
        when(interactions.current(u,a)).thenReturn(Map.of("status","ACTIVE","mode","conversation"));
        var result=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"그만"));
        assertThat(result.get("reply").toString()).contains("여기까지");
        verify(interactions,never()).cancel(any(),any(),any());
    }
    @Test void standingStillOrSilentNeverEndsTheConversationOnlyALongAwayTabDoes(){
        long now=1_000_000_000L;var you=resident(u,"다영","world",0,"u1");
        var s=new AgentConversation.Session();s.activeAt=now;
        assertThat(AgentConversation.idleReason(s,you,0,now)).isNull();
        // fake clock: an hour of no words and no steps
        assertThat(AgentConversation.idleReason(s,you,0,now+60*60_000L)).as("10+ minutes idle keeps the resident").isNull();
        assertThat(AgentConversation.idleReason(s,you,now-AgentConversation.SAFETY_AWAY_END_MS+1000,now)).as("tab away for under 30 minutes").isNull();
        assertThat(AgentConversation.idleReason(s,you,now-AgentConversation.SAFETY_AWAY_END_MS,now)).isEqualTo("AWAY");
        assertThat(AgentConversation.SAFETY_AWAY_END_MS).isEqualTo(30*60_000L);
    }
    @Test void cleanupClosesAnAwayUsersConversationAndReleasesTheResident(){
        var interactions=enabledInteractions();UUID s=open(u,a);
        service.cleanupDisconnected();verify(interactions,never()).cancelPending(any(),any());
        when(island.awaySince(u)).thenReturn(System.currentTimeMillis()-AgentConversation.SAFETY_AWAY_END_MS-1);
        service.cleanupDisconnected();
        verify(interactions).cancelPending(u,s);
        assertThat(open(v,a)).as("another user can call the resident again").isNotNull();
    }
    @SuppressWarnings("unchecked")
    @Test void cleanupKeepsAnIdleConversationPastTenMinutesButEndsAfterARealDisconnect(){
        var interactions=enabledInteractions();UUID s=open(u,a);var keep=new AgentConversation.Close(s);
        var live=(Map<UUID,AgentConversation.Session>)org.springframework.test.util.ReflectionTestUtils.getField(service,"sessions");
        var session=live.get(u);
        session.activeAt=System.currentTimeMillis()-15*60_000L;
        service.keepalive(u,keep);service.cleanupDisconnected();
        verify(interactions,never()).cancelPending(any(),any());
        assertThat(service.keepalive(u,keep)).containsEntry("sessionId",s);
        // the user's connection goes away (tab closed): after the 30 s grace the session ends and the resident is released
        present.set(List.of(resident(a,"신일","world",2,"a1")));
        session.touched=System.currentTimeMillis()-31_000;
        service.cleanupDisconnected();
        verify(interactions).cancelPending(u,s);
        present.set(List.of(resident(u,"다영","world",0,"u2"),resident(v,"주현","world",1,"v1"),resident(a,"신일","world",2,"a1")));
        assertThat(open(v,a)).isNotNull();
    }

    @Test void aHomeVisitedTogetherCarriesTheConversationInAndOutThenCallsTheResidentAgain(){
        var interactions=enabledInteractions();UUID s=open(u,a),space=UUID.randomUUID();String room="space:"+space;
        when(visits.present(any(),eq(space))).thenReturn(true);
        when(interactions.sharedPlaces(u,a,s)).thenReturn(Set.of("world",room));
        Map<String,Object> visit=Map.of("id",UUID.randomUUID(),"status","ACTIVE","mode","home","stopped",false);
        when(interactions.current(u,a)).thenReturn(visit);
        var keep=new AgentConversation.Close(s);
        // The user walks in first: the conversation waits for the resident, and words wait a moment.
        present.set(List.of(resident(u,"다영",room,0,"u1"),resident(a,"신일","world",2,"a1")));
        assertThat(service.keepalive(u,keep)).containsEntry("sessionId",s).containsEntry("interaction",visit);
        assertThatThrownBy(()->service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"들어와"))).hasMessageContaining("금방 갈게요");
        // Both inside: they keep talking in the home.
        present.set(List.of(resident(u,"다영",room,0,"u1"),resident(a,"신일",room,2,"a1")));
        assertThat(service.keepalive(u,keep)).containsEntry("interaction",visit);
        assertThat(service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"안녕"))).doesNotContainKey("ended");
        // The user walks out first, then the resident: the conversation goes on and calls the resident to follow again.
        present.set(List.of(resident(u,"다영","world",0,"u1"),resident(a,"신일",room,2,"a1")));
        assertThat(service.keepalive(u,keep)).containsEntry("sessionId",s);
        when(interactions.current(u,a)).thenReturn(Map.of("status","CANCELLED","mode","home","stopped",true,"reason","USER_LEFT"));
        when(interactions.pause(any(),any(),any(),any(),any(),any())).thenThrow(new com.ssafy.seoulisland.mvp.ApiProblem(409,"RUNNER_UNAVAILABLE","지금은 함께 움직이기 어려워요."))
                .thenReturn(Map.of("id",UUID.randomUUID(),"status","PROPOSED","mode","conversation"));
        present.set(List.of(resident(u,"다영","world",0,"u1"),resident(a,"신일","world",2,"a1")));
        assertThat(service.keepalive(u,keep)).as("still leaving the home: retried quietly").doesNotContainKey("pauseError");
        assertThat(service.keepalive(u,keep).get("interaction").toString()).contains("mode=conversation","status=PROPOSED");
        verify(interactions,atLeast(2)).pause(eq(u),eq(a),eq(s),any(),any(),any());
        verify(interactions,never()).cancelPending(any(),any());
    }
    @Test void goingIntoAnotherPlaceAloneKeepsTheConversationWaitingUntilTheyMeetAgain(){
        var interactions=enabledInteractions();UUID s=open(u,a),space=UUID.randomUUID();String room="space:"+space;
        when(visits.present(any(),eq(space))).thenReturn(true);
        when(interactions.sharedPlaces(u,a,s)).thenReturn(Set.of());
        present.set(List.of(resident(u,"다영",room,0,"u1"),resident(a,"신일","world",2,"a1")));
        assertThat(service.keepalive(u,new AgentConversation.Close(s))).as("waits instead of ending").containsEntry("sessionId",s).doesNotContainKey("pauseError");
        assertThatThrownBy(()->service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"안녕"))).hasMessageContaining("금방 갈게요");
        service.cleanupDisconnected();verify(interactions,never()).cancelPending(any(),any());
        // back outside: the conversation goes on and the resident is called again
        when(interactions.current(u,a)).thenReturn(null);
        when(interactions.pause(any(),any(),any(),any(),any(),any())).thenReturn(Map.of("id",UUID.randomUUID(),"status","PROPOSED","mode","conversation"));
        present.set(List.of(resident(u,"다영","world",0,"u1"),resident(a,"신일","world",2,"a1")));
        assertThat(service.keepalive(u,new AgentConversation.Close(s)).get("interaction").toString()).contains("status=PROPOSED");
    }
    Island.ConversationVehicle myCar(boolean driving){return new Island.ConversationVehicle(u,"m"+u,"u1","world",0,0,0,UUID.randomUUID(),null,false,driving,driving,null,u,List.of());}
    Map<String,Object> rideProposal(){return Map.of("id",UUID.randomUUID(),"reply","차에 타기 요청을 보낼게요. 수락해 주세요.","state","PROPOSED","status","PROPOSED","mode","ride_user_driver");}
    @Test void myCarWordsInEverydayFormsStartTheRealRide() throws Exception {
        for(String line:List.of("내 차 타","내 차에 타","내 차 타고 가자","차 타자 ㅋㅋ")){
            var interactions=enabledInteractions();UUID s=open(u,a);
            when(island.conversationVehicle(u)).thenReturn(myCar(true));
            when(interactions.proposeVehicle(any(),any(),any(),any(),any(),any(),any(),any(),any())).thenReturn(rideProposal());
            var result=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),line));
            assertThat(result).as(line).containsEntry("intent","VEHICLE").containsEntry("role","agent_passenger");
            assertThat(result.get("reply").toString()).as(line).doesNotContain("어려워").doesNotContain("친구");
            verify(interactions).proposeVehicle(eq(u),eq(a),eq(s),any(),any(),any(),isNull(),eq("agent_passenger"),any());
            verify(model,never()).answer(anyString(),anyString(),anyList(),anyBoolean());
            service.close(u,new AgentConversation.Close(s));
        }
    }
    @Test void demoCompanionGetsIntoMyCarThreeSecondsAfterIStartDrivingOncePerDrive() throws Exception {
        var interactions=enabledInteractions();when(interactions.demo()).thenReturn(true);UUID s=open(u,a);
        when(interactions.proposeVehicle(any(),any(),any(),any(),any(),any(),any(),any(),any())).thenReturn(rideProposal());
        when(island.conversationVehicle(u)).thenReturn(myCar(true));
        service.keepalive(u,new AgentConversation.Close(s));
        verify(interactions,never()).proposeVehicle(any(),any(),any(),any(),any(),any(),any(),any(),any());
        Thread.sleep(AgentConversation.AUTO_RIDE_AFTER_MS+200);
        service.keepalive(u,new AgentConversation.Close(s));service.keepalive(u,new AgentConversation.Close(s));
        verify(interactions,times(1)).proposeVehicle(eq(u),eq(a),eq(s),any(),any(),any(),isNull(),eq("agent_passenger"),any());
        // 내리고 다시 몰면 다시 3초 뒤
        when(island.conversationVehicle(u)).thenReturn(myCar(false));service.keepalive(u,new AgentConversation.Close(s));
        when(island.conversationVehicle(u)).thenReturn(myCar(true));service.keepalive(u,new AgentConversation.Close(s));
        verify(interactions,times(1)).proposeVehicle(any(),any(),any(),any(),any(),any(),any(),any(),any());
        Thread.sleep(AgentConversation.AUTO_RIDE_AFTER_MS+200);
        service.keepalive(u,new AgentConversation.Close(s));
        verify(interactions,times(2)).proposeVehicle(any(),any(),any(),any(),any(),any(),any(),any(),any());
    }
    @Test void aRideWithoutSayingWhoDrivesIsAskedBackWhenIAmNotInMyCar() throws Exception {
        var interactions=enabledInteractions();UUID s=open(u,a);
        when(island.conversationVehicle(u)).thenReturn(myCar(false));
        var asked=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"차 타자 ㅋㅋ"));
        assertThat(asked).containsEntry("state","NEEDS_CONFIRMATION");assertThat(asked.get("reply").toString()).contains("누가 운전");
        verify(interactions,never()).proposeVehicle(any(),any(),any(),any(),any(),any(),any(),any(),any());
    }
    @Test void modelHeardARideAndTheRealRideStepsFollowNotAPreparedRefusal() throws Exception {
        var interactions=enabledInteractions();UUID s=open(u,a);
        when(island.conversationVehicle(u)).thenReturn(myCar(true));
        when(interactions.proposeVehicle(any(),any(),any(),any(),any(),any(),any(),any(),any())).thenReturn(rideProposal());
        when(model.answer(anyString(),anyString(),anyList(),anyBoolean())).thenReturn(new AgentConversationModel.Answer("지금은 함께 움직이기 어려워요.","VEHICLE",null));
        var heard=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"오늘 내 붕붕이로 한 바퀴 어때"));
        assertThat(heard).containsEntry("intent","VEHICLE").containsEntry("role","agent_passenger").containsEntry("by","interaction-prepared");
        assertThat(heard.get("reply").toString()).doesNotContain("어려워");
        verify(interactions).proposeVehicle(eq(u),eq(a),eq(s),any(),any(),any(),isNull(),eq("agent_passenger"),any());
    }
    @Test void missingCarLicenseOrSeatIsSaidBrieflyInsteadOfFailing() throws Exception {
        Map<String,String> lines=Map.of("VEHICLE_NONE","차가 아직 없네요.","VEHICLE_NO_LICENSE","면허가 있어야 운전할 수 있어요.","VEHICLE_FULL","자리가 꽉 찼어요.","VEHICLE_NOT_READY","먼저 차에 타서");
        for(var e:lines.entrySet()){
            var interactions=enabledInteractions();UUID s=open(u,a);
            when(interactions.proposeVehicle(any(),any(),any(),any(),any(),any(),any(),any(),any())).thenThrow(new com.ssafy.seoulisland.mvp.ApiProblem(409,e.getKey(),"x"));
            var said=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"내 차 타"));
            assertThat(said).as(e.getKey()).containsEntry("intent","VEHICLE").containsEntry("state","UNAVAILABLE");
            assertThat(said.get("reply").toString()).as(e.getKey()).contains(e.getValue()).doesNotContain("친구");
            service.close(u,new AgentConversation.Close(s));
        }
        var interactions=enabledInteractions();UUID s=open(u,a);
        when(interactions.proposeVehicle(any(),any(),any(),any(),any(),any(),any(),any(),any())).thenThrow(new com.ssafy.seoulisland.mvp.ApiProblem(409,"INTERACTION_BUSY","이미 함께하는 일이 있어요."));
        assertThatThrownBy(()->service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"내 차 타"))).hasMessageContaining("이미 함께하는 일");
    }
    @Test void askingAgainWhileGoingHomeTogetherGetsAShortYesNotARefusal() throws Exception {
        var interactions=enabledInteractions();UUID s=open(u,a);
        when(interactions.current(u,a)).thenReturn(Map.of("status","ACTIVE","mode","home"));
        for(String line:List.of("우리 집 가자","빨리 와","집에 가자 ㅋㅋ")){
            Thread.sleep(710);
            var again=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),line));
            assertThat(again.get("reply")).as(line).isEqualTo("네, 가고 있어요.");
        }
        verify(interactions,never()).proposeHome(any(),any(),any(),any(),any(),any(),any(),any());
        verify(interactions,never()).propose(any(),any(),any(),any(),any(),any(),any(),any());
    }
    @Test void outOfTheCarTheConversationCallsTheResidentAgainQuietly(){
        var interactions=enabledInteractions();UUID s=open(u,a);var keep=new AgentConversation.Close(s);
        when(interactions.current(u,a)).thenReturn(Map.of("id",UUID.randomUUID(),"status","DONE","mode","ride_user_driver","stopped",true));
        when(interactions.pause(any(),any(),any(),any(),any(),any())).thenThrow(new com.ssafy.seoulisland.mvp.ApiProblem(409,"RUNNER_UNAVAILABLE","지금은 함께 움직이기 어려워요."))
                .thenReturn(Map.of("id",UUID.randomUUID(),"status","PROPOSED","mode","conversation"));
        assertThat(service.keepalive(u,keep)).as("still getting out of the car: retried quietly").doesNotContainKey("pauseError");
        assertThat(service.keepalive(u,keep).get("interaction").toString()).contains("mode=conversation","status=PROPOSED");
    }
    // ---------- 63빌딩 경기에 AI 주민 부르기 (4-1) ----------
    AgentStairsHolds stairsHolds(){var h=new AgentStairsHolds();service.stairsHolds(h);return h;}
    @Test void residentInvitedToTheStairsGameIsBusyForOthersAndMyConversationWaitsThenCallsItBack(){
        var interactions=enabledInteractions();var holds=stairsHolds();UUID s=open(u,a);var keep=new AgentConversation.Close(s);
        holds.hold(a,u,UUID.randomUUID(),true);
        assertThatThrownBy(()->open(v,a)).as("first caller keeps the resident (bundle 2)").hasMessageContaining("63빌딩 경기에 가는 중");
        // In the game room the conversation waits quietly and is not ended for being in another place.
        present.set(List.of(resident(u,"다영","mini:stairsrelay",0,"u1"),resident(a,"신일","mini:stairsrelay",2,"a1")));
        assertThat(service.keepalive(u,keep)).containsOnlyKeys("sessionId");
        service.cleanupDisconnected();
        verify(interactions,never()).cancelPending(any(),any());
        // After the game: back on the island the resident that was following me is called back, even though the follow had failed.
        holds.release(a);
        when(interactions.current(u,a)).thenReturn(Map.of("status","FAILED","mode","conversation","stopped",true,"reason","SPACE_CHANGED"));
        assertThat(service.keepalive(u,keep)).as("still on the results screen").containsOnlyKeys("sessionId");
        present.set(List.of(resident(u,"다영","world",0,"u1"),resident(a,"신일","world",2,"a1")));
        when(interactions.pause(any(),any(),any(),any(),any(),any())).thenThrow(new com.ssafy.seoulisland.mvp.ApiProblem(409,"RUNNER_UNAVAILABLE","지금은 함께 움직이기 어려워요."))
                .thenReturn(Map.of("id",UUID.randomUUID(),"status","PROPOSED","mode","conversation"));
        assertThat(service.keepalive(u,keep)).as("still leaving the game room: retried quietly").doesNotContainKeys("pauseError","interaction");
        assertThat(service.keepalive(u,keep).get("interaction").toString()).contains("mode=conversation","status=PROPOSED");
        assertThat(holds.rejoinDue(u,a)).isFalse();
        assertThat(holds.holder(a)).isNull();
    }
    @Test void residentInvitedOnlyByTheButtonIsNotCalledToFollowAfterTheGame(){
        var interactions=enabledInteractions();var holds=stairsHolds();UUID s=open(u,a);
        holds.hold(b,u,UUID.randomUUID(),false);
        assertThat(holds.keeps(u,b)).isTrue();
        holds.release(b);
        assertThat(holds.holder(b)).isNull();
        assertThat(holds.rejoinDue(u,b)).isFalse();
        assertThat(holds.keeps(u,b)).isFalse();
        when(interactions.current(u,a)).thenReturn(Map.of("id",UUID.randomUUID(),"status","ACTIVE","mode","conversation","stopped",false));
        service.keepalive(u,new AgentConversation.Close(s));
        verify(interactions,never()).pause(any(),eq(b),any(),any(),any(),any());
    }
    @Test void inTheGameRoomTheConversationWaitsThreeMinutesForAnInvitationThenEndsAsBefore(){
        var s=new AgentConversation.Session();s.agent=a;s.userConnection="u1";s.agentConnection="a1";s.place="world";
        var live=List.of(resident(u,"다영","mini:stairsrelay",0,"u1"),resident(a,"신일","world",2,"a1"));
        long t=100_000_000;
        assertThat(service.keptForStairs(u,s,live,t)).isTrue();
        assertThat(service.keptForStairs(u,s,live,t+AgentConversation.STAIRS_PICK_MS-1)).isTrue();
        assertThat(service.keptForStairs(u,s,live,t+AgentConversation.STAIRS_PICK_MS)).isFalse();
        var other=new AgentConversation.Session();other.agent=a;other.userConnection="u1";other.agentConnection="a1";other.place="world";
        assertThat(service.keptForStairs(u,other,List.of(resident(u,"다영","mini:duckboat",0,"u1"),resident(a,"신일","world",2,"a1")),t)).as("another game ends it as before").isFalse();
        when(island.awaySince(u)).thenReturn(t-AgentConversation.SAFETY_AWAY_END_MS);
        assertThat(service.keptForStairs(u,other,live,t)).as("away (tab hidden) still ends it").isFalse();
    }
    @Test void partnerAndOtherTalkersAreKnownForTheGameInvitation(){
        open(u,a);
        assertThat(service.partnerOf(u)).isEqualTo(a);
        assertThat(service.partnerOf(v)).isNull();
        assertThat(service.talkingWith(a,u)).isNull();
        assertThat(service.talkingWith(a,v)).isEqualTo(u);
    }

    @SuppressWarnings("unchecked")
    @Test void threeQuickMessagesAreAnsweredInOrderEachWithThePreviousRepliesAsContext() throws Exception {
        useModelFixture();UUID s=open(u,a);
        List<String> order=Collections.synchronizedList(new ArrayList<>());List<List<String>> contexts=Collections.synchronizedList(new ArrayList<>());
        doAnswer(call->{String m=call.getArgument(0);order.add(m);contexts.add(List.copyOf((List<String>)call.getArgument(2)));Thread.sleep(150);return new AgentConversationModel.Answer(m+" 답이에요.","CHAT",null);})
                .when(model).answer(anyString(),anyString(),anyList(),anyBoolean());
        ExecutorService pool=Executors.newFixedThreadPool(3);
        try{
            long started=System.currentTimeMillis();List<Future<Map<String,Object>>> sent=new ArrayList<>();
            for(String m:List.of("이 색 어때","저 모양은 어때","그럼 이건 어때")){sent.add(pool.submit(()->service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),m))));Thread.sleep(40);}
            List<String> replies=new ArrayList<>();for(var f:sent)replies.add(f.get(10,TimeUnit.SECONDS).get("reply").toString());
            long total=System.currentTimeMillis()-started;
            assertThat(order).containsExactly("이 색 어때","저 모양은 어때","그럼 이건 어때");
            assertThat(replies).containsExactly("이 색 어때 답이에요.","저 모양은 어때 답이에요.","그럼 이건 어때 답이에요.");
            assertThat(contexts.get(1)).contains("상대: 이 색 어때","나: 이 색 어때 답이에요.");
            assertThat(contexts.get(2)).contains("나: 이 색 어때 답이에요.","나: 저 모양은 어때 답이에요.");
            assertThat(total).as("three turns, each about 150 ms of model time, processed one after another").isLessThan(5_000);
        }finally{pool.shutdownNow();}
    }
    @Test void aFailedCallOrFollowIsCalledAgainQuietlyOnceItHasStopped(){
        var interactions=enabledInteractions();UUID s=open(u,a);var keep=new AgentConversation.Close(s);
        when(interactions.current(u,a)).thenReturn(Map.of("id",UUID.randomUUID(),"status","FAILED","mode","follow","stopped",false,"reason","PATH_FAILED"));
        var stopping=service.keepalive(u,keep);
        assertThat(stopping).doesNotContainKey("pauseError");verify(interactions,never()).pause(any(),any(),any(),any(),any(),any());
        when(interactions.current(u,a)).thenReturn(Map.of("id",UUID.randomUUID(),"status","FAILED","mode","follow","stopped",true,"reason","PATH_FAILED"));
        when(interactions.pause(any(),any(),any(),any(),any(),any())).thenReturn(Map.of("id",UUID.randomUUID(),"status","PROPOSED","mode","conversation"));
        var again=service.keepalive(u,keep);
        assertThat(again).doesNotContainKey("pauseError");assertThat(again.get("interaction").toString()).contains("status=PROPOSED");
        verify(interactions,times(1)).pause(eq(u),eq(a),eq(s),any(),any(),any());
        service.keepalive(u,keep);verify(interactions,times(1)).pause(eq(u),eq(a),eq(s),any(),any(),any());
    }
    @Test void letsGoFishingStartsTheFollowAtOnceAndSaysYesToFishing(){
        var interactions=enabledInteractions();UUID s=open(u,a);
        var result=service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"낚시하자"));
        assertThat(result).containsEntry("intent","FOLLOW").containsEntry("state","PROPOSED");
        assertThat(result.get("reply").toString()).contains("낚시");
        verify(interactions).propose(eq(u),eq(a),eq(s),any(),any(),any(),isNull(),any());
        verifyNoInteractions(model);
    }
    @Test void fallbackLinesArePoliteShortAndFollowTheResidentsOwnLastLine(){
        String food=AgentConversationIntent.fallback("뭐 먹었어?",List.of(),0);
        assertThat(food).contains("먹었어요");
        assertThat(AgentConversationIntent.fallback("왜?",List.of("상대: 뭐 먹었어?","나: "+food),0)).contains("고팠");
        assertThat(AgentConversationIntent.fallback("오늘 날씨 어때?",List.of(),1)).contains("날");
        for(String line:List.of("안녕","이건 뭐야?","그렇구나","왜?","배고파"))for(int i=0;i<3;i++){
            String said=AgentConversationIntent.fallback(line,List.of(),i);
            assertThat(AgentConversationModel.toneMatches(said,true)).as(said).isTrue();
            assertThat(said).doesNotContain("다시 말","바빠","잠시 뒤","따라갈게","도착");
        }
        assertThat(AgentConversationIntent.together("fishing")).contains("낚시");
    }
}
