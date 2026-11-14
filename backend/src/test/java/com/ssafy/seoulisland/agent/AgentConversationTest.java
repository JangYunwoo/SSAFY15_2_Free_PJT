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
        when(island.conversationExchange(any(),any(),any(),any(),any())).thenReturn(true);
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
    @Test void onlyOneUserOwnsAnAgentAndRepeatedSelectionIsIdempotent(){
        UUID s=open(u,a);assertThat(open(u,a)).isEqualTo(s);
        assertThatThrownBy(()->open(v,a)).hasMessageContaining("다른 주민");
        service.close(u,new AgentConversation.Close(s));assertThat(open(v,a)).isNotNull();
    }
    @Test void ongoingConversationHasNoTurnQuotaAndStillRejectsOldDuplicateRequests(){
        UUID s=open(u,a),first=UUID.randomUUID();
        service.turn(u,new AgentConversation.Turn(s,first,"안녕"));
        for(int i=0;i<513;i++)service.turn(u,new AgentConversation.Turn(s,UUID.randomUUID(),"안녕"));
        assertThat(open(u,a)).isEqualTo(s);
        assertThatThrownBy(()->service.turn(u,new AgentConversation.Turn(s,first,"안녕"))).hasMessageContaining("지난 요청");
        verify(island,times(514)).conversationExchange(any(),any(),any(),any(),any());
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
    @Test void modelFailureDoesNotBlockOtherConversations() throws Exception {
        useModelFixture();UUID first=open(u,a),other=open(v,b);
        when(model.answer(anyString(),anyString(),anyList(),anyBoolean())).thenReturn(new AgentConversationModel.Answer(null,null,"MODEL_TIMEOUT"));
        assertThatThrownBy(()->service.turn(u,new AgentConversation.Turn(first,UUID.randomUUID(),"이 색은 어때?"))).hasMessageContaining("답이 늦어");
        assertThat(service.turn(v,new AgentConversation.Turn(other,UUID.randomUUID(),"안녕"))).containsEntry("by","prepared");
        Thread.sleep(710);
        assertThatThrownBy(()->service.turn(v,new AgentConversation.Turn(other,UUID.randomUUID(),"이 색은 어때?"))).hasMessageContaining("답이 늦어");
        verify(model,times(2)).answer(anyString(),anyString(),anyList(),anyBoolean());
    }
    @Test void preparedIntentsNeverExecuteAndDeduplicate() {
        UUID session=open(u,a),request=UUID.randomUUID();var turn=new AgentConversation.Turn(session,request,"같이 ㄱ?");
        var first=service.turn(u,turn);assertThat(first).containsEntry("intent","FOLLOW").containsEntry("state","UNAVAILABLE").containsEntry("by","prepared");
        assertThat(first.get("reply").toString()).doesNotContain("따라갈게","같이 가자");
        assertThat(service.turn(u,turn)).isSameAs(first);
        verify(island,times(1)).conversationExchange(any(),any(),any(),any(),any());verifyNoInteractions(model);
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
            verify(island,never()).conversationExchange(any(),any(),any(),any(),any());
        } finally {release.countDown();executor.shutdownNow();}
    }
    @Test void synonymsNegationAndPassengerRoles() {
        for(String line:List.of("같이 갈래?","같이 가자","같이 ㄱ?","너도 올래?","따라와")) assertThat(AgentConversationIntent.of(line).intent()).as(line).isEqualTo("FOLLOW");
        for(String line:List.of("같이 가지 말자","아니 가지 마","따라오지 마","됐어")) assertThat(AgentConversationIntent.of(line).intent()).isEqualTo("CANCEL");
        assertThat(AgentConversationIntent.of("내가 탈게").role()).isEqualTo("user_passenger");
        assertThat(AgentConversationIntent.of("내 차 타").role()).isEqualTo("agent_passenger");
        assertThat(AgentConversationIntent.of("같이 타자").role()).isEqualTo("unspecified");
        for(String line:List.of("지금 뭐해?","네 집은 어디에 있어?"))assertThat(AgentConversationIntent.of(line).intent()).isEqualTo("UNSUPPORTED");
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
            assertThat(writes).hasValue(0);verify(island,never()).conversationExchange(any(),any(),any(),any(),any());
        } finally {release.countDown();executor.shutdownNow();}
    }
}
