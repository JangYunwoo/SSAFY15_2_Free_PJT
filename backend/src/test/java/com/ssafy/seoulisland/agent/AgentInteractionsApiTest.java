package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.*;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.npc.NpcThinkBridge;
import com.ssafy.seoulisland.support.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={"app.agents.conversation.interactions-enabled=true","app.agents.conversation.reply-delay-min-ms=0","app.agents.conversation.reply-delay-max-ms=0"})
@ActiveProfiles("test")
// 시연 템플릿 대화(AgentDemoDialogue, 기본 켜짐)는 대화를 열자마자 follow 로 바꾼다 — 이 테스트는 기본 동작(conversation)을 검증한다
@org.springframework.test.context.TestPropertySource(properties="app.agents.demo-dialogue.enabled=false")
@ContextConfiguration(initializers={PostgresInitializer.class,S3MockInitializer.class})
class AgentInteractionsApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired AgentInteractions interactions;
    @Autowired AgentInteractionHomes homes;
    @Autowired AgentConversationKnowledge knowledge;
    @Autowired AgentChatTurns chatTurns;
    @Autowired AgentSociety society;
    @Autowired AgentAcquaintance acquaintance;
    @Autowired AgentConversation conversations;
    @MockitoBean Island island;
    @MockitoBean AgentRoster roster;
    @MockitoBean NpcThinkBridge brain;
    final AtomicReference<List<Island.ConversationResident>> live=new AtomicReference<>();
    final AtomicReference<Map<UUID,Island.ConversationVehicle>> vehicleLive=new AtomicReference<>(Map.of());
    final List<String> createdAgentLogins=new ArrayList<>();
    record User(UUID id,String login,String cookie) {}
    ApiClient api(){return new ApiClient(port);}
    User create(boolean agent){
        String login="ix"+UUID.randomUUID().toString().replace("-","").substring(0,12),name="동행"+login.substring(2,6);
        if(agent){jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))",login,name,"{}");createdAgentLogins.add(login);}
        assertThat(api().send("POST","/api/v1/auth/signup",Map.of("loginId",login,"password","testpassword1","nickname",name),null).status()).isBetween(200,299);
        String cookie=api().send("POST","/api/v1/auth/login",Map.of("loginId",login,"password","testpassword1"),null).cookie();
        return new User(UUID.fromString(api().send("GET","/api/v1/me",null,cookie).child("player").get("id").toString()),login,cookie);
    }
    Island.ConversationResident resident(User u,double x,double z){return new Island.ConversationResident(u.id(),"m"+u.id(),"동행"+u.login().substring(2,6),"world",x,z,u.login());}
    Map<String,String> headers(User u){var csrf=api().send("GET","/api/v1/auth/csrf",null,u.cookie());return Map.of("Cookie",u.cookie(),csrf.body().get("headerName").toString(),csrf.body().get("token").toString());}
    ApiClient.Res post(User u,String path,Object body){return api().sendWithHeaders("POST",path,body,headers(u));}
    ApiClient.Res get(User u,String path){return api().send("GET",path,null,u.cookie());}
    String open(User u,User a){var r=post(u,"/api/v1/agent-conversations/session",Map.of("targetId",a.id()));assertThat(r.status()).isEqualTo(200);return r.body().get("sessionId").toString();}
    ApiClient.Res say(User u,String session,String text)throws Exception{Thread.sleep(710);return post(u,"/api/v1/agent-conversations/turn",Map.of("sessionId",session,"requestId",UUID.randomUUID(),"text",text));}
    UUID propose(User u,User a)throws Exception{var r=say(u,open(u,a),"같이 ㄱ?");assertThat(r.status()).as(r.body().toString()).isEqualTo(200);assertThat(r.body()).containsEntry("state","PROPOSED");return UUID.fromString(r.child("interaction").get("id").toString());}
    ApiClient.Res report(User a,UUID id,String action,long token){return post(a,"/api/v1/agent/interactions/"+id,Map.of("fencingToken",token,"action",action));}
    void ready(User u,User a){
        live.set(List.of(resident(u,0,0),resident(a,2,0)));
        assertThat(post(a,"/api/v1/agent/lease",Map.of("holder","interaction-test","ttlSeconds",600)).status()).isEqualTo(200);
        assertThat(post(a,"/api/v1/agent/heartbeat",Map.of("activity","explore","state","free","place","world","fencingToken",1)).status()).isEqualTo(200);
    }
    @BeforeEach void setup(){
        interactions.clock(Clock.systemUTC());
        when(island.conversationResidents()).thenAnswer(x->live.get()==null?List.of():live.get());
        when(island.conversationVehicles(any(),any())).thenAnswer(x->vehicleLive.get());
        when(island.conversationVehicle(any())).thenAnswer(x->{UUID id=x.getArgument(0);return vehicleLive.get().get(id);});
        when(island.conversationAllowed(any())).thenReturn(true);when(island.conversationSay(any(),any(),any(),anyBoolean(),any(),any())).thenReturn(true);
        when(roster.dutyOf(any())).thenReturn(new AgentRoster.Duty(true,null,"test"));
    }
    @AfterEach void retireFixtureCards(){
        // Shared test DB: fixture residents must not consume a later roster test's population quota.
        for(String login:createdAgentLogins)jdbc.update("UPDATE agent_cards SET enabled=false WHERE login_id=?",login);
    }
    UUID pause(User u,User a){
        var opened=post(u,"/api/v1/agent-conversations/session",Map.of("targetId",a.id()));
        assertThat(opened.status()).as(opened.body().toString()).isEqualTo(200);
        assertThat(opened.child("interaction")).containsEntry("mode","conversation").containsEntry("state","PROPOSED");
        return UUID.fromString(opened.child("interaction").get("id").toString());
    }
    /** 대화 열기 (시연 대사 모드면 바로 따라가기, 아니면 대화 멈춤으로 시작). */
    UUID call(User u,User a){
        var opened=post(u,"/api/v1/agent-conversations/session",Map.of("targetId",a.id()));
        assertThat(opened.status()).as(opened.body().toString()).isEqualTo(200);
        return UUID.fromString(opened.child("interaction").get("id").toString());
    }
    String session(User u){return jdbc.queryForObject("SELECT interaction->>'sessionId' FROM agent_social_plans WHERE creator_player_id=? ORDER BY created_at DESC LIMIT 1",String.class,u.id());}
    Island.ConversationResident at(User u,String place){return new Island.ConversationResident(u.id(),"m"+u.id(),"동행"+u.login().substring(2,6),place,0,0,u.login());}
    @Test void demoCallerInsideAGameKeepsTheFollowWaitingAndTheRunnerSeesApart(){
        interactions.demo(com.ssafy.seoulisland.demo.CompanionDemo.of(true));
        try{
            User u=create(false),a=create(true);ready(u,a);UUID id=pause(u,a);String s=session(u);
            report(a,id,"START",1);
            live.set(List.of(at(u,"mini:fruit"),resident(a,2,0)));
            var view=get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1");
            assertThat(view.status()).as(view.body().toString()).isEqualTo(200);
            assertThat(view.body()).containsEntry("status","ACTIVE").containsEntry("apart",true);
            assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).status()).isEqualTo(200);
            assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("status","ACTIVE");
            // back on the island: the same plan goes on (no new call), the apart mark is gone
            live.set(List.of(resident(u,0,0),resident(a,2,0)));
            var back=get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1");
            assertThat(back.body()).containsEntry("status","ACTIVE").doesNotContainKey("apart");
        }finally{interactions.demo(com.ssafy.seoulisland.demo.CompanionDemo.of(false));}
    }
    @Test void withoutTheDemoACallerInsideAGameStillEndsTheFollow(){
        User u=create(false),a=create(true);ready(u,a);UUID id=pause(u,a);
        report(a,id,"START",1);
        live.set(List.of(at(u,"mini:fruit"),resident(a,2,0)));
        assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("status","FAILED").containsEntry("reason","SPACE_CHANGED");
    }
    @Test void keepaliveAndCloseWithOnlyTheSessionIdAreAccepted(){
        // 화면은 {sessionId} 만 보낸다 (release 는 선택). 없는 칸 때문에 400 이 되면 대화 · 동행 확인이 모두 끊긴다
        User u=create(false),a=create(true);ready(u,a);pause(u,a);String s=session(u);
        var kept=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s));
        assertThat(kept.status()).as(kept.body().toString()).isEqualTo(200);
        assertThat(post(u,"/api/v1/agent-conversations/close",Map.of("sessionId",s)).status()).isEqualTo(200);
    }
    @Test void conversationCloseWaitsForActualStopAndDoesNotClaimEarlyResume(){
        User u=create(false),a=create(true);ready(u,a);UUID id=pause(u,a);String s=session(u);
        assertThat(report(a,id,"START",1).body()).containsEntry("state","ACTIVE").containsEntry("stopped",false);
        assertThat(post(u,"/api/v1/agent-conversations/close",Map.of("sessionId",s)).status()).isEqualTo(200);
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("state","CANCEL_REQUESTED").containsEntry("stopped",false);
        assertThat(report(a,id,"STOP",1).body()).containsEntry("state","CANCELLED").containsEntry("stopped",true);
        assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).status()).isEqualTo(409);
    }
    @Test void conversationTransfersSameBodyPlanToFollowAndSwitchingAwayEndsIt(){
        User u=create(false),a=create(true);ready(u,a);UUID id=pause(u,a);String s=session(u);
        report(a,id,"START",1);
        var action=post(u,"/api/v1/agent-conversations/turn",Map.of("sessionId",s,"requestId",UUID.randomUUID(),"text","따라와"));
        assertThat(action.status()).as(action.body().toString()).isEqualTo(200);
        assertThat(action.child("interaction")).containsEntry("id",id.toString()).containsEntry("mode","follow").containsEntry("status","ACTIVE");
        // Closing the session (another resident double-clicked) sends the old one back to its own work.
        post(u,"/api/v1/agent-conversations/close",Map.of("sessionId",s));
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("state","CANCEL_REQUESTED");
        assertThat(report(a,id,"STOP",1).body()).containsEntry("state","CANCELLED").containsEntry("stopped",true);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_social_plans WHERE creator_player_id=?",Integer.class,u.id())).isEqualTo(1);
    }
    @Test void theLatestCallerTakesTheResidentOverAndTheEarlierCallersLateCloseCannotStopIt(){
        User u=create(false),v=create(false),a=create(true);ready(u,a);live.set(List.of(resident(u,0,0),resident(v,1,0),resident(a,2,0)));
        UUID id=pause(u,a);String old=session(u);report(a,id,"START",1);
        var other=post(v,"/api/v1/agent-conversations/session",Map.of("targetId",a.id()));
        assertThat(other.status()).as(other.body().toString()).isEqualTo(200);assertThat(other.body()).doesNotContainKey("pauseError");
        String taken=other.body().get("sessionId").toString();
        // the earlier caller's plan is cancelled and its screen is told why (once)
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("state","CANCEL_REQUESTED");
        var told=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",old));
        assertThat(told.status()).isEqualTo(409);assertThat(told.body().get("message").toString()).contains("다른 분이 불러서");
        // the old body stops, then the new caller's call is made (quietly while it was still stopping)
        assertThat(report(a,id,"STOP",1).body()).containsEntry("stopped",true);
        var call=post(v,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",taken));
        assertThat(call.status()).isEqualTo(200);assertThat(call.body()).doesNotContainKey("pauseError");
        UUID next=UUID.fromString(call.child("interaction").get("id").toString());
        assertThat(call.child("interaction")).containsEntry("mode","conversation").containsEntry("status","PROPOSED");
        report(a,next,"START",1);
        // late events from the earlier caller cannot undo the new owner
        post(u,"/api/v1/agent-conversations/close",Map.of("sessionId",old));
        assertThat(post(u,"/api/v1/agent-conversations/interactions/"+next+"/cancel",Map.of()).status()).isEqualTo(403);
        assertThat(get(v,"/api/v1/agent-conversations/interactions/"+next).body()).containsEntry("state","ACTIVE");
    }
    @Test void longConversationGetsFreshActionExpiryWhenTransferredToFollow(){
        User u=create(false),a=create(true);ready(u,a);UUID id=pause(u,a);report(a,id,"START",1);
        jdbc.update("UPDATE agent_social_plans SET expires_at=now()-interval '1 second' WHERE id=?",id);
        var response=post(u,"/api/v1/agent-conversations/turn",Map.of("sessionId",session(u),"requestId",UUID.randomUUID(),"text","따라와"));
        assertThat(response.status()).as(response.body().toString()).isEqualTo(200);
        assertThat(response.child("interaction")).containsEntry("status","ACTIVE").containsEntry("mode","follow");
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("status","ACTIVE");
    }
    @Test void stopFollowingEndsTheConversationAndTheResidentNeverFollowsAgain()throws Exception{
        for(String bye:List.of("그만 따라와","헤어지자","동행 취소","따라오지 마")){
            User u=create(false),a=create(true);ready(u,a);UUID id=pause(u,a);String s=session(u);report(a,id,"START",1);
            assertThat(say(u,s,"따라와").status()).isEqualTo(200);
            var ended=say(u,s,bye);
            assertThat(ended.status()).as(bye).isEqualTo(200);assertThat(ended.body()).as(bye).containsEntry("ended",true).containsEntry("reply","");
            assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).as(bye).containsEntry("state","CANCEL_REQUESTED");
            assertThat(report(a,id,"STOP",1).body()).containsEntry("state","CANCELLED").containsEntry("stopped",true);
            // The old keepalive can no longer call the resident back.
            assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).status()).as(bye).isEqualTo(409);
            assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_social_plans WHERE creator_player_id=? AND status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE')",Integer.class,u.id())).as(bye).isZero();
        }
    }
    @Test void farCallWordsMakeTheResidentComeAndKeepFollowingWithoutDistanceLimit()throws Exception{
        for(String call:List.of("일로 와봐","이리 와","같이 가자")){
            User u=create(false),a=create(true);ready(u,a);live.set(List.of(resident(u,0,0),resident(a,300,0)));
            UUID id=pause(u,a);String s=session(u);
            var come=say(u,s,call);
            assertThat(come.status()).as(call+come.body()).isEqualTo(200);
            assertThat(come.body()).as(call).containsEntry("intent","FOLLOW");
            assertThat(come.body().get("reply").toString()).as(call).doesNotContain("뜻인가요");
            assertThat(come.child("interaction")).as(call).containsEntry("id",id.toString()).containsEntry("mode","follow").containsEntry("state","PROPOSED");
            assertThat(report(a,id,"START",1).body()).as(call).containsEntry("state","ACTIVE");
            live.set(List.of(resident(u,500,0),resident(a,0,0)));
            assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).as(call).containsEntry("status","ACTIVE");
            var again=say(u,s,"같이 가자");
            assertThat(again.body().get("reply")).as(call).isEqualTo("네, 같이 가요.");
            post(u,"/api/v1/agent-conversations/close",Map.of("sessionId",s));report(a,id,"STOP",1);
        }
    }
    @Test void aCalledResidentKeepsFollowingThroughAShiftChange()throws Exception{
        User u=create(false),a=create(true);ready(u,a);UUID id=pause(u,a);String s=session(u);
        when(roster.dutyOf(a.id())).thenReturn(new AgentRoster.Duty(false,null,"shift"));
        var follow=say(u,s,"같이 가자");
        assertThat(follow.status()).as(follow.body().toString()).isEqualTo(200);
        assertThat(follow.child("interaction")).containsEntry("id",id.toString()).containsEntry("mode","follow");
        assertThat(report(a,id,"START",1).body()).containsEntry("state","ACTIVE");
    }
    @Test void followOfALiveConversationDoesNotRunOutOfTime(){
        User u=create(false),a=create(true);ready(u,a);UUID id=pause(u,a);String s=session(u);report(a,id,"START",1);
        assertThat(post(u,"/api/v1/agent-conversations/turn",Map.of("sessionId",s,"requestId",UUID.randomUUID(),"text","따라와")).status()).isEqualTo(200);
        jdbc.update("UPDATE agent_social_plans SET expires_at=now()+interval '30 seconds' WHERE id=?",id);
        assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT expires_at>now()+interval '10 minutes' FROM agent_social_plans WHERE id=?",Boolean.class,id)).isTrue();
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("state","ACTIVE");
    }
    @Test void failedApproachIsCalledAgainQuietlyOnTheNextKeepalive(){
        User u=create(false),a=create(true);ready(u,a);UUID id=pause(u,a);String s=session(u);report(a,id,"START",1);
        assertThat(post(a,"/api/v1/agent/interactions/"+id,Map.of("fencingToken",1,"action","FAIL","reason","PATH_FAILED")).status()).isEqualTo(200);
        report(a,id,"STOP",1);
        var again=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s));
        assertThat(again.body()).doesNotContainKey("pauseError");
        assertThat(again.child("interaction")).containsEntry("status","PROPOSED").containsEntry("mode","conversation");
        assertThat(again.child("interaction").get("id")).isNotEqualTo(id.toString());
        // spaced out: the next keepalive keeps that one call
        assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).child("interaction")).containsEntry("id",again.child("interaction").get("id"));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_social_plans WHERE creator_player_id=?",Integer.class,u.id())).isEqualTo(2);
    }
    @Test void distantAwayResidentCanAcceptAConversationWithoutNearDistanceAdmission(){
        User u=create(false),a=create(true);ready(u,a);
        jdbc.update("UPDATE agent_heartbeats SET state='away' WHERE player_id=?",a.id());
        live.set(List.of(resident(u,0,0),resident(a,300,0)));
        UUID id=pause(u,a);assertThat(report(a,id,"START",1).status()).isEqualTo(200);
        assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("status","ACTIVE");
    }
    @Test void missingConversationKeepaliveExpiresWithControlledClockAndRequiresCleanup(){
        User u=create(false),a=create(true);ready(u,a);UUID id=pause(u,a);String s=session(u);
        Instant initial=Instant.now();interactions.clock(Clock.fixed(initial.plusSeconds(20),ZoneOffset.UTC));
        assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).status()).isEqualTo(200);
        interactions.clock(Clock.fixed(initial.plusSeconds(46),ZoneOffset.UTC));
        // A connected conversation can wait for a safe transaction boundary beyond 45 seconds.
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("state","PROPOSED");
        assertThat(report(a,id,"START",1).status()).isEqualTo(200);
        post(u,"/api/v1/agent-conversations/close",Map.of("sessionId",s));report(a,id,"STOP",1);
        interactions.clock(Clock.systemUTC());
        id=pause(u,a);s=session(u);report(a,id,"START",1);
        Instant now=Instant.now();
        for(int seconds:List.of(8,16,24)){
            interactions.clock(Clock.fixed(now.plusSeconds(seconds),ZoneOffset.UTC));
            assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("status","ACTIVE");
        }
        interactions.clock(Clock.fixed(now.plusSeconds(31),ZoneOffset.UTC));
        var result=get(u,"/api/v1/agent-conversations/interactions/"+id).body();
        assertThat(result).containsEntry("state","CLEANUP_REQUIRED").containsEntry("stopped",false);
        assertThat(report(a,id,"STOP",1).body()).containsEntry("stopped",true);
    }

    @Test void calledResidentThatNeverStartsShowsNoticeThenExpiresWithRetryMessage(){
        User u=create(false),a=create(true);ready(u,a);UUID id=pause(u,a);String s=session(u);
        Instant initial=Instant.now();
        interactions.clock(Clock.fixed(initial.plusSeconds(5),ZoneOffset.UTC));
        assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).status()).isEqualTo(200);
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("state","PROPOSED").doesNotContainKey("waiting");
        interactions.clock(Clock.fixed(initial.plusSeconds(20),ZoneOffset.UTC));
        assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).status()).isEqualTo(200);
        var waiting=get(u,"/api/v1/agent-conversations/interactions/"+id).body();
        assertThat(waiting).containsEntry("state","PROPOSED").containsEntry("waiting",true);
        assertThat(waiting.get("reply").toString()).contains("금방 갈게");
        for(int seconds=40;seconds<=80;seconds+=20){
            interactions.clock(Clock.fixed(initial.plusSeconds(seconds),ZoneOffset.UTC));
            assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).status()).isEqualTo(200);
        }
        interactions.clock(Clock.fixed(initial.plusSeconds(95),ZoneOffset.UTC));
        var kept=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s));
        assertThat(kept.status()).isEqualTo(200);
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("state","FAILED").containsEntry("reason","REQUEST_EXPIRED").containsEntry("stopped",true);
        // no "다시 불러 주세요": the server calls again by itself
        var recalled=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s));
        assertThat(recalled.body()).doesNotContainKey("pauseError");
        assertThat(recalled.child("interaction")).containsEntry("status","PROPOSED");assertThat(recalled.child("interaction").get("id")).isNotEqualTo(id.toString());
        // The late runner can no longer start the expired call.
        assertThat(report(a,id,"START",1).status()).isEqualTo(409);
        // Calling again opens a fresh request.
        interactions.clock(Clock.systemUTC());
        post(u,"/api/v1/agent-conversations/close",Map.of("sessionId",s));
        assertThat(pause(u,a)).isNotEqualTo(id);
    }

    @Test void activeConversationCanTransferAfterAdmissionWindowWithKeepalives(){
        User u=create(false),a=create(true);ready(u,a);UUID id=pause(u,a);String s=session(u);report(a,id,"START",1);
        Instant start=Instant.now();
        for(int seconds=8;seconds<=64;seconds+=8){
            interactions.clock(Clock.fixed(start.plusSeconds(seconds),ZoneOffset.UTC));
            assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("status","ACTIVE");
            assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).status()).isEqualTo(200);
        }
        var action=post(u,"/api/v1/agent-conversations/turn",Map.of("sessionId",s,"requestId",UUID.randomUUID(),"text","따라와"));
        assertThat(action.status()).as(action.body().toString()).isEqualTo(200);
        assertThat(action.child("interaction")).containsEntry("id",id.toString()).containsEntry("status","ACTIVE").containsEntry("mode","follow");
    }
    @Test void reselectWaitsForOldStopThenCreatesNewSessionPause(){
        User u=create(false),a=create(true);ready(u,a);UUID old=pause(u,a);String previous=session(u);report(a,old,"START",1);
        post(u,"/api/v1/agent-conversations/close",Map.of("sessionId",previous));
        String next=open(u,a);assertThat(next).isNotEqualTo(previous);
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+old).body()).containsEntry("state","CANCEL_REQUESTED");
        assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",next)).child("interaction")).containsEntry("id",old.toString());
        report(a,old,"STOP",1);
        var refreshed=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",next));
        assertThat(refreshed.child("interaction")).containsEntry("mode","conversation").containsEntry("state","PROPOSED");
        UUID current=UUID.fromString(refreshed.child("interaction").get("id").toString());assertThat(current).isNotEqualTo(old);
        report(a,current,"START",1);post(u,"/api/v1/agent-conversations/close",Map.of("sessionId",previous));
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+current).body()).containsEntry("state","ACTIVE");
    }

    UUID car(User owner){
        UUID op=UUID.randomUUID(),id=UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,'SEED',?,?,'COMMITTED')",op,owner.id(),"seed-"+op,"0".repeat(64));
        jdbc.update("INSERT INTO drawn_vehicles(id,owner_player_id,name,generator_version,mesh_json,look_json,model_code,business_operation_id) VALUES (?,?,'test',1,'{}','{}','open-common',?)",id,owner.id(),op);
        jdbc.update("INSERT INTO player_driving_licenses(player_id) VALUES (?)",owner.id());
        assertThat(api().send("PUT","/api/v1/me/drawn-vehicles/"+id+"/active",null,owner.cookie()).status()).isEqualTo(200);return id;
    }
    Island.ConversationVehicle vehicle(User who,UUID car,boolean driving,UUID driver,List<UUID> riders){
        var r=live.get().stream().filter(x->x.playerId().equals(who.id())).findFirst().orElseThrow();
        return new Island.ConversationVehicle(who.id(),r.publicId(),r.connection(),r.place(),r.x(),r.z(),0,null,car,false,driving,driving,driver,who.id(),riders);
    }
    @Test void vehicleRoleAndDestinationNeedConfirmationAndActualBoardingArrivalAndAlighting()throws Exception{
        User u=create(false),a=create(true);ready(u,a);UUID car=car(a);vehicleLive.set(Map.of(u.id(),vehicle(u,null,false,null,List.of()),a.id(),vehicle(a,car,false,null,List.of())));
        String s=open(u,a);
        assertThat(say(u,s,"같이 타자").body()).containsEntry("state","NEEDS_CONFIRMATION");
        assertThat(say(u,s,"네가 운전해").body().get("reply").toString()).contains("어디");
        // No friendship needed: the answer to "어디로 갈까?" starts the ride at once.
        var proposal=say(u,s,"경복궁");assertThat(proposal.status()).as(proposal.body().toString()).isEqualTo(200);assertThat(proposal.body()).containsEntry("role","user_passenger");
        assertThat(proposal.body().toString()).doesNotContain("친구");
        // The same request again is not refused.
        var again=say(u,s,"경복궁까지 태워 줄래?");assertThat(again.status()).as(again.body().toString()).isEqualTo(200);
        assertThat(again.child("interaction")).containsEntry("id",proposal.child("interaction").get("id"));
        UUID id=UUID.fromString(proposal.child("interaction").get("id").toString());assertThat(proposal.child("interaction")).containsEntry("mode","ride_agent_driver");
        report(a,id,"START",1);assertThat(report(a,id,"DONE",1).body()).containsEntry("code","NOT_ARRIVED");
        live.set(List.of(resident(u,1,-23),resident(a,1,-23)));
        vehicleLive.set(Map.of(u.id(),vehicle(u,null,false,a.id(),List.of()),a.id(),vehicle(a,car,true,null,List.of(u.id()))));
        assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").child("vehicle")).containsEntry("seated",true);
        assertThat(report(a,id,"DONE",1).body()).containsEntry("code","NOT_ARRIVED");
        vehicleLive.set(Map.of(u.id(),vehicle(u,null,false,null,List.of()),a.id(),vehicle(a,car,false,null,List.of())));
        assertThat(report(a,id,"DONE",1).body()).containsEntry("status","DONE");
        assertThat(report(a,id,"STOP",1).body()).containsEntry("status","DONE").containsEntry("reason",null);
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body().get("reply").toString()).contains("도착");
    }
    @Test void demoLetsRideSaidWhileWalkingBoardsTheUsersCarOnceTheyDriveAndNegationDoesNotRide()throws Exception{
        interactions.demo(com.ssafy.seoulisland.demo.CompanionDemo.of(true));
        try{
            User u=create(false),a=create(true);ready(u,a);UUID car=car(u);
            vehicleLive.set(Map.of(u.id(),vehicle(u,car,false,null,List.of()),a.id(),vehicle(a,null,false,null,List.of())));
            String s=open(u,a);
            var later=say(u,s,"같이 타자");
            assertThat(later.status()).as(later.body().toString()).isEqualTo(200);
            assertThat(later.body()).containsEntry("state","PENDING").containsEntry("role","agent_passenger").doesNotContainKey("interaction");
            assertThat(later.body().get("reply").toString()).doesNotContain("누가 운전");
            // still walking: nothing yet
            assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).child("interaction")).doesNotContainEntry("mode","ride_user_driver");
            // the user starts driving their own car → the resident is sent to board it (the existing ride plan)
            vehicleLive.set(Map.of(u.id(),vehicle(u,car,true,null,List.of()),a.id(),vehicle(a,null,false,null,List.of())));
            var boarding=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s));
            assertThat(boarding.status()).as(boarding.body().toString()).isEqualTo(200);
            assertThat(boarding.child("interaction")).containsEntry("mode","ride_user_driver");
            // used once: a later drive does not board again by itself
            assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_social_plans WHERE creator_player_id=? AND interaction->>'mode'='ride_user_driver'",Integer.class,u.id())).isEqualTo(1);

            User w=create(false),b=create(true);ready(w,b);UUID wcar=car(w);
            vehicleLive.set(Map.of(w.id(),vehicle(w,wcar,false,null,List.of()),b.id(),vehicle(b,null,false,null,List.of())));
            String ws=open(w,b);
            say(w,ws,"같이 타자");
            assertThat(say(w,ws,"아니 같이 타지 마").body()).containsEntry("intent","CANCEL");
            vehicleLive.set(Map.of(w.id(),vehicle(w,wcar,true,null,List.of()),b.id(),vehicle(b,null,false,null,List.of())));
            post(w,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",ws));
            assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_social_plans WHERE creator_player_id=? AND interaction->>'mode' LIKE 'ride_%'",Integer.class,w.id())).as("\"타지 마\" cancels the pending ride").isZero();
        }finally{interactions.demo(com.ssafy.seoulisland.demo.CompanionDemo.of(false));}
    }
    @Test void demoRideWhileAlreadyDrivingBoardsAtOnce()throws Exception{
        interactions.demo(com.ssafy.seoulisland.demo.CompanionDemo.of(true));
        try{
            User u=create(false),a=create(true);ready(u,a);UUID car=car(u);
            vehicleLive.set(Map.of(u.id(),vehicle(u,car,true,null,List.of()),a.id(),vehicle(a,null,false,null,List.of())));
            var ride=say(u,open(u,a),"차에 타");
            assertThat(ride.status()).as(ride.body().toString()).isEqualTo(200);
            assertThat(ride.child("interaction")).containsEntry("mode","ride_user_driver");
        }finally{interactions.demo(com.ssafy.seoulisland.demo.CompanionDemo.of(false));}
    }
    @Test void passengerCannotAcknowledgeCleanupWhileStillSeatedAndCannotStartASecondRide()throws Exception{
        User u=create(false),a=create(true);ready(u,a);UUID car=car(u);
        vehicleLive.set(Map.of(u.id(),vehicle(u,car,true,null,List.of()),a.id(),vehicle(a,null,false,null,List.of())));
        var proposal=say(u,open(u,a),"내 차 타");UUID id=UUID.fromString(proposal.child("interaction").get("id").toString());
        assertThat(proposal.child("interaction")).containsEntry("mode","ride_user_driver");report(a,id,"START",1);
        vehicleLive.set(Map.of(u.id(),vehicle(u,car,true,null,List.of(a.id())),a.id(),vehicle(a,null,false,u.id(),List.of())));
        get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1");
        post(u,"/api/v1/agent-conversations/interactions/"+id+"/cancel",Map.of());
        assertThat(report(a,id,"STOP",1).body()).containsEntry("code","NOT_STOPPED");
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("state","CANCEL_REQUESTED");
        assertThat(say(u,open(u,a),"따라와").body()).containsEntry("code","INTERACTION_BUSY");
        vehicleLive.set(Map.of(u.id(),vehicle(u,car,true,null,List.of()),a.id(),vehicle(a,null,false,null,List.of())));
        assertThat(report(a,id,"STOP",1).body()).containsEntry("state","CANCELLED");
    }
    @Test void ownershipChangeAndAReportFailWithoutAFalseVehicleCompletion()throws Exception{
        User u=create(false),a=create(true);ready(u,a);UUID car=car(a);
        vehicleLive.set(Map.of(u.id(),vehicle(u,null,false,null,List.of()),a.id(),vehicle(a,car,false,null,List.of())));
        var proposal=say(u,open(u,a),"경복궁으로 태워줘");UUID id=UUID.fromString(proposal.child("interaction").get("id").toString());report(a,id,"START",1);
        jdbc.update("UPDATE drawn_vehicles SET deleted_at=now() WHERE id=?",car);
        var failed=get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1");
        assertThat(failed.body()).containsEntry("status","FAILED").containsEntry("reason","VEHICLE_CHANGED");assertThat(report(a,id,"DONE",1).status()).isEqualTo(409);
        report(a,id,"STOP",1);jdbc.update("UPDATE drawn_vehicles SET deleted_at=NULL WHERE id=?",car);
        var next=say(u,open(u,a),"경복궁으로 태워줘");UUID nextId=UUID.fromString(next.child("interaction").get("id").toString());
        // Friendship is not a ride condition; a report (block) still is.
        jdbc.update("INSERT INTO player_reports(reporter_player_id,target_player_id,type) VALUES (?,?,'ABUSE')",u.id(),a.id());
        assertThat(get(a,"/api/v1/agent/interactions/"+nextId+"?fencingToken=1").body()).containsEntry("reason","PERMISSION_CHANGED");
    }
    @AfterEach void restore(){interactions.clock(Clock.systemUTC());}
    String nickname(User x){return jdbc.queryForObject("SELECT nickname FROM players WHERE id=?",String.class,x.id());}
    @Test void notAFriendTheResidentGetsInMyCarFromFollowingAndFollowsAgainAfterGettingOut()throws Exception{
        User u=create(false),a=create(true);ready(u,a);UUID car=car(u);
        vehicleLive.set(Map.of(u.id(),vehicle(u,car,true,null,List.of()),a.id(),vehicle(a,null,false,null,List.of())));
        UUID id=pause(u,a);String s=session(u);report(a,id,"START",1);
        assertThat(say(u,s,"같이 가자").child("interaction")).containsEntry("id",id.toString()).containsEntry("mode","follow");
        // "내 차에 타 ㅋㅋ" while following takes over the same plan; no friendship, no "이미 함께하는 일이 있어요".
        var ride=say(u,s,"내 차에 타 ㅋㅋ");assertThat(ride.status()).as(ride.body().toString()).isEqualTo(200);
        assertThat(ride.body()).containsEntry("intent","VEHICLE").containsEntry("role","agent_passenger");
        assertThat(ride.child("interaction")).containsEntry("id",id.toString()).containsEntry("mode","ride_user_driver");
        assertThat(ride.body().toString()).doesNotContain("친구");
        assertThat(say(u,s,"내 차 타").child("interaction")).as("asked again: not refused").containsEntry("id",id.toString());
        vehicleLive.set(Map.of(u.id(),vehicle(u,car,true,null,List.of(a.id())),a.id(),vehicle(a,null,false,u.id(),List.of())));
        assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").child("vehicle")).containsEntry("seated",true);
        vehicleLive.set(Map.of(u.id(),vehicle(u,car,true,null,List.of()),a.id(),vehicle(a,null,false,null,List.of())));
        assertThat(report(a,id,"DONE",1).body()).containsEntry("status","DONE");
        assertThat(report(a,id,"STOP",1).body()).containsEntry("stopped",true);
        assertThat(post(a,"/api/v1/agent/heartbeat",Map.of("activity","explore","state","free","place","world","fencingToken",1)).status()).isEqualTo(200);
        // Out of the car the same conversation calls the resident again, so it follows the user.
        var keep=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s));assertThat(keep.status()).as(keep.body().toString()).isEqualTo(200);
        assertThat(keep.body()).doesNotContainKey("pauseError");
        assertThat(keep.child("interaction")).containsEntry("mode","conversation").containsEntry("state","PROPOSED");
        assertThat(keep.child("interaction").get("id")).isNotEqualTo(id.toString());
    }
    @Test void missingLicenseCarOrSeatIsToldAsAShortReason()throws Exception{
        User u=create(false),a=create(true),v=create(false);ready(u,a);String s=open(u,a);
        vehicleLive.set(Map.of(u.id(),vehicle(u,null,false,null,List.of()),a.id(),vehicle(a,null,false,null,List.of())));
        var noLicense=say(u,s,"내 차 타");assertThat(noLicense.status()).as(noLicense.body().toString()).isEqualTo(200);
        assertThat(noLicense.body()).containsEntry("intent","VEHICLE").containsEntry("state","UNAVAILABLE");
        assertThat(noLicense.body().get("reply").toString()).contains("면허가 있어야");
        UUID car=car(u);
        assertThat(say(u,s,"내 차 타").body().get("reply").toString()).as("has a car, not in it yet").contains("먼저 차에 타");
        vehicleLive.set(Map.of(u.id(),vehicle(u,car,true,null,List.of(v.id())),a.id(),vehicle(a,null,false,null,List.of())));
        assertThat(say(u,s,"내 차 타").body().get("reply").toString()).as("drawn car has one seat").contains("자리가 꽉 찼");
        User w=create(false),b=create(true);ready(w,b);jdbc.update("INSERT INTO player_driving_licenses(player_id) VALUES (?)",w.id());
        vehicleLive.set(Map.of(w.id(),vehicle(w,null,false,null,List.of()),b.id(),vehicle(b,null,false,null,List.of())));
        var noCar=say(w,open(w,b),"내 차 타");assertThat(noCar.body().get("reply").toString()).contains("차가 아직 없네");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_social_plans WHERE creator_player_id IN (?,?) AND interaction->>'mode' LIKE 'ride_%'",Integer.class,u.id(),w.id())).isZero();
    }
    @Test void farAwayResidentIsNotRefusedForHomeAndRepeatedRequestsGetAShortYes()throws Exception{
        User u=create(false),a=create(true);ready(u,a);Home h=home(u,"먼 집",true);
        live.set(List.of(resident(u,124.5,119.7),resident(a,424.5,119.7)));
        String s=open(u,a);
        var visit=say(u,s,"우리 집 가자");assertThat(visit.status()).as(visit.body().toString()).isEqualTo(200);
        UUID id=UUID.fromString(visit.child("interaction").get("id").toString());
        assertThat(visit.child("interaction")).containsEntry("mode","home").containsEntry("state","PROPOSED");
        assertThat(report(a,id,"START",1).body()).as("300 m away: no TOO_FAR").containsEntry("state","ACTIVE");
        live.set(List.of(resident(u,124.5,119.7),resident(a,324.5,119.7)));
        assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("status","ACTIVE");
        for(String again:List.of("우리 집 가자","빨리 와","우리 집으로 가자 ㅋㅋ")){
            var r=say(u,s,again);assertThat(r.status()).as(again+r.body()).isEqualTo(200);
            assertThat(r.body().get("reply")).as(again).isEqualTo("네, 가고 있어요.");
        }
        assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("status","ACTIVE").containsEntry("mode","home");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_social_plans WHERE creator_player_id=?",Integer.class,u.id())).isEqualTo(1);
        assertThat(h.space()).isNotNull();
    }
    @Test void residentsNeverBefriendEachOtherButAPersonsRequestIsAccepted(){
        User a=create(true),b=create(true),u=create(false);
        var ai=post(a,"/api/v1/me/friends/requests",Map.of("nickname",nickname(b)));
        assertThat(ai.status()).isEqualTo(422);assertThat(ai.body()).containsEntry("code","AGENT_PAIR");
        // An old AI-to-AI request left in the table cannot be accepted any more.
        jdbc.update("INSERT INTO friendships(requester_id,addressee_id) VALUES (?,?)",b.id(),a.id());
        assertThat(post(a,"/api/v1/me/friends/"+b.id()+"/accept",Map.of()).body()).containsEntry("code","AGENT_PAIR");
        assertThat(jdbc.queryForObject("SELECT status FROM friendships WHERE requester_id=? AND addressee_id=?",String.class,b.id(),a.id())).isEqualTo("PENDING");
        var human=post(u,"/api/v1/me/friends/requests",Map.of("nickname",nickname(a)));
        assertThat(human.status()).as(human.body().toString()).isBetween(200,201);assertThat(human.body()).containsEntry("status","PENDING");
        var accepted=post(a,"/api/v1/me/friends/"+u.id()+"/accept",Map.of());
        assertThat(accepted.status()).as(accepted.body().toString()).isEqualTo(200);assertThat(accepted.body()).containsEntry("status","ACCEPTED");
        var back=post(a,"/api/v1/me/friends/requests",Map.of("nickname",nickname(create(false))));
        assertThat(back.status()).as("an AI may still ask a person").isBetween(200,201);
    }
    @Test void residentsWhoPlayedTogetherKeepTheirCloseToneWithoutTheFriendList(){
        User a=create(true),b=create(true),c=create(true),u=create(false);
        // Old AI-to-AI friendship rows (to be deleted) no longer count.
        jdbc.update("INSERT INTO friendships(requester_id,addressee_id,status,accepted_at) VALUES (?,?,'ACCEPTED',now())",a.id(),c.id());
        assertThat(chatTurns.relation(a.id(),c.id(),false).relation()).isEqualTo("stranger");
        assertThat(chatTurns.relation(a.id(),b.id(),false).relation()).isEqualTo("stranger");
        jdbc.update("INSERT INTO agent_interactions(agent_id,other_id,kind) VALUES (?,?,'together')",a.id(),b.id());
        assertThat(chatTurns.relation(b.id(),a.id(),false)).isEqualTo(new AgentChatTurns.Relation("friend","casual"));
        assertThat(chatTurns.relation(a.id(),b.id(),false).tone()).isEqualTo("casual");
        @SuppressWarnings("unchecked") var rows=(List<Map<String,Object>>)society.relations(a.id()).get("relations");
        assertThat(rows).anySatisfy(r->{assertThat(r).containsEntry("nickname",nickname(b));assertThat((List<Object>)r.get("kinds")).contains((Object)"friend");});
        // A person's friendship is unchanged.
        jdbc.update("INSERT INTO friendships(requester_id,addressee_id,status,accepted_at) VALUES (?,?,'ACCEPTED',now())",u.id(),a.id());
        assertThat(chatTurns.relation(a.id(),u.id(),false).relation()).isEqualTo("friend");
        @SuppressWarnings("unchecked") var circle=acquaintance.circle(a.id(),Instant.now(),20);
        assertThat(circle).containsEntry("count",2L);assertThat((List<Object>)circle.get("names")).containsExactlyInAnyOrder((Object)nickname(u),nickname(b));
    }
    @Test void admissionIsNotAcceptanceAndRunnerNeedsExactIdentityLeaseAndProtocol()throws Exception{
        User u=create(false),a=create(true),other=create(true),v=create(false);ready(u,a);UUID id=propose(u,a);
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("state","PROPOSED");
        assertThat(get(v,"/api/v1/agent-conversations/interactions/"+id).status()).isEqualTo(403);
        assertThat(get(u,"/api/v1/agent/interactions/"+id+"?fencingToken=1").status()).isEqualTo(403);
        assertThat(report(other,id,"START",1).status()).isEqualTo(403);
        assertThat(report(a,id,"START",2).status()).isEqualTo(409);
        assertThat(post(a,"/api/v1/agent/social-plans/"+id+"/status",Map.of("status","ACTIVE")).body()).containsEntry("code","INTERACTION_PROTOCOL_REQUIRED");
        assertThat(post(a,"/api/v1/agent/social-plans/"+id+"/respond",Map.of("response","ACCEPTED")).status()).isEqualTo(409);
        assertThat(report(a,id,"START",1).body()).containsEntry("state","ACTIVE");
        assertThat(report(a,id,"START",1).body()).containsEntry("state","ACTIVE");
        String reopened=open(u,a);
        assertThat(say(u,reopened,"내 기억 삭제하지 마").body()).containsEntry("by","prepared");
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("state","ACTIVE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_social_plans WHERE id=?",Integer.class,id)).isEqualTo(1);
        assertThat(post(u,"/api/v1/agent-conversations/interactions/"+id+"/cancel",Map.of()).body()).containsEntry("state","CANCEL_REQUESTED");
        assertThat(report(a,id,"STOP",1).body()).containsEntry("state","CANCELLED");
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body()).containsEntry("state","CANCELLED");
        UUID newer=propose(u,a);post(u,"/api/v1/agent-conversations/interactions/"+id+"/cancel",Map.of());
        assertThat(get(a,"/api/v1/agent/interactions/"+newer+"?fencingToken=1").body()).containsEntry("state","PROPOSED");
    }
    @Test void staleSessionsReconnectAndTakeoverNeverStartAnOldTask()throws Exception{
        User u=create(false),a=create(true);ready(u,a);UUID old=propose(u,a);post(u,"/api/v1/agent-conversations/close",Map.of("sessionId",session(u)));open(u,a);
        assertThat(report(a,old,"START",1).status()).isEqualTo(409);
        UUID next=propose(u,a);
        var oldResident=resident(u,0,0);live.set(List.of(new Island.ConversationResident(u.id(),oldResident.publicId(),oldResident.name(),"world",0,0,"new-user-connection"),resident(a,2,0)));
        assertThat(get(a,"/api/v1/agent/interactions/"+next+"?fencingToken=1").body()).containsEntry("reason","DISCONNECTED");
        ready(u,a);UUID takeover=propose(u,a);
        jdbc.update("UPDATE agent_leases SET holder='replacement',token=2,acquired_at=now() WHERE player_id=?",a.id());
        assertThat(report(a,takeover,"START",1).status()).isEqualTo(409);
        assertThat(get(a,"/api/v1/agent/interactions/"+takeover+"?fencingToken=2").body()).containsEntry("reason","LEASE_CHANGED");
    }
    @Test void expiryPermissionDutyAndMissingKeepaliveEndWithoutCompletionClaim()throws Exception{
        User u=create(false),a=create(true);ready(u,a);UUID expired=propose(u,a);
        // A follow of a call waits like the call itself (a subway ride may end first), then gives up.
        interactions.clock(Clock.offset(Clock.systemUTC(),Duration.ofSeconds(46)));
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+expired).body()).containsEntry("state","PROPOSED");
        interactions.clock(Clock.offset(Clock.systemUTC(),Duration.ofSeconds(91)));
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+expired).body()).containsEntry("reason","REQUEST_EXPIRED");
        interactions.clock(Clock.systemUTC());UUID denied=propose(u,a);when(island.conversationAllowed(u.id())).thenReturn(false);
        assertThat(get(a,"/api/v1/agent/interactions/"+denied+"?fencingToken=1").body()).containsEntry("reason","PERMISSION_CHANGED");
        when(island.conversationAllowed(u.id())).thenReturn(true);UUID lost=propose(u,a);assertThat(report(a,lost,"START",1).status()).isEqualTo(200);
        interactions.clock(Clock.offset(Clock.systemUTC(),Duration.ofSeconds(11)));
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+lost).body()).containsEntry("state","FAILED").containsEntry("reason","NETWORK");
        interactions.clock(Clock.systemUTC());when(roster.dutyOf(a.id())).thenReturn(new AgentRoster.Duty(false,null,"manual"));
        assertThat(say(u,open(u,a),"따라와").body()).containsEntry("code","RUNNER_UNAVAILABLE");
    }
    @Test void namedDestinationClarifiesAndCompletionRequiresBothActualPositions()throws Exception{
        User u=create(false),a=create(true);ready(u,a);String s=open(u,a);
        assertThat(say(u,s,"집 가자").body()).containsEntry("state","NEEDS_CONFIRMATION");
        var proposal=say(u,s,"경복궁");assertThat(proposal.status()).isEqualTo(200);UUID id=UUID.fromString(proposal.child("interaction").get("id").toString());
        assertThat(report(a,id,"START",1).body()).containsEntry("status","ACTIVE");
        assertThat(report(a,id,"DONE",1).body()).containsEntry("code","NOT_ARRIVED");
        live.set(List.of(resident(u,1,-23),resident(a,1,-23)));
        assertThat(report(a,id,"DONE",1).body()).containsEntry("status","DONE");
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body().get("reply").toString()).contains("도착");
    }

    record Home(UUID asset,UUID space){}
    Home home(User owner,String name,boolean publicEntry){
        UUID parcel=UUID.randomUUID(),asset=UUID.randomUUID(),space=UUID.randomUUID();
        String code="SONGPA-APT1-"+parcel.toString().substring(0,8);
        jdbc.update("INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,building_code,unit_label) VALUES (?,?,?,'송파구','STUDIO','APARTMENT',2000,2000,'SONGPA-APT1',?)",parcel,code,name,parcel.toString().substring(0,8));
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'PROPERTY',?,'ACTIVE')",asset,owner.id());
        jdbc.update("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price) VALUES (?,?,'STUDIO',2000)",asset,parcel);
        jdbc.update("INSERT INTO space_instances(id,property_asset_id) VALUES (?,?)",space,asset);
        if(!publicEntry)jdbc.update("UPDATE property_parcels SET property_class='WORKSHOP' WHERE id=?",parcel);
        return new Home(asset,space);
    }
    void position(User u,User a,String userPlace,String agentPlace,double x,double z){
        live.set(List.of(new Island.ConversationResident(u.id(),"m"+u.id(),"사용자",userPlace,x,z,u.login()),
            new Island.ConversationResident(a.id(),"m"+a.id(),"시민",agentPlace,x,z,a.login())));
        vehicleLive.set(Map.of(u.id(),vehicle(u,null,false,null,List.of()),a.id(),vehicle(a,null,false,null,List.of())));
    }
    void userEnters(User u,Home h){
        var result=post(u,"/api/v1/spaces/"+h.space()+"/enter",Map.of("returnPosition",Map.of("x",124.5,"z",119.7,"ry",0)));
        assertThat(result.status()).as(result.body().toString()).isEqualTo(200);
    }
    @Test void homeResolutionRequiresOwnerPermissionUniqueCurrentHomeAndTrustedDoor()throws Exception{
        User u=create(false),a=create(true),v=create(false);ready(u,a);String session=open(u,a);
        assertThat(say(u,session,"집 가자").body()).containsEntry("state","NEEDS_CONFIRMATION");
        assertThat(say(u,session,"내 집").body()).containsEntry("state","UNAVAILABLE");
        Home first=home(u,"햇살 101호",false);
        assertThat(homes.resolve(u.id(),a.id(),"내 집",null).home()).isNull();
        jdbc.update("UPDATE property_parcels SET property_class='APARTMENT' WHERE id=(SELECT parcel_id FROM property_instances WHERE owned_asset_id=(SELECT property_asset_id FROM space_instances WHERE id=?))",first.space());
        var selected=homes.resolve(u.id(),a.id(),"내 집",null).home();
        assertThat(selected).containsEntry("spaceId",first.space().toString()).containsEntry("x",124.5).containsEntry("z",119.7);
        Home second=home(u,"햇살 102호",true);home(v,"다른 사람 집",true);
        assertThat(homes.resolve(u.id(),a.id(),"내 집",null).state()).isEqualTo("NEEDS_CONFIRMATION");
        assertThat(homes.resolve(u.id(),a.id(),"102호",u.id()).home()).containsEntry("spaceId",second.space().toString());
        assertThat(homes.resolve(u.id(),a.id(),"너의 집",null).home()).isNull();
        jdbc.update("UPDATE owned_assets SET owner_player_id=? WHERE id=?",v.id(),second.asset());
        assertThat(homes.valid(u.id(),a.id(),selected)).isTrue();
        assertThat(homes.resolve(u.id(),a.id(),"102호",u.id()).home()).isNull();
        for(String text:List.of("집값 올려","내 집 가지 마","남의 집 가자","내 집 가자 그리고 구매해"))assertThat(AgentInteractionHomes.request(text)).as(text).isFalse();
    }
    @Test void homeVisitUsesExistingEntryAndExactRegistrationThenExitBeforeResume()throws Exception{
        User u=create(false),a=create(true);ready(u,a);Home h=home(u,"검증 집",true);
        position(u,a,"world","world",124.5,119.7);
        var proposal=say(u,open(u,a),"우리 집 가자");assertThat(proposal.status()).as(proposal.body().toString()).isEqualTo(200);
        UUID id=UUID.fromString(proposal.child("interaction").get("id").toString());assertThat(proposal.child("interaction")).containsEntry("mode","home");
        assertThat(report(a,id,"START",1).status()).isEqualTo(200);
        assertThat(report(a,id,"ENTER_HOME",1).body()).containsEntry("code","HOME_ENTRY_NOT_READY");
        position(u,a,"shop:residence:SONGPA-APT1-1","world",124.5,119.7);
        assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("status","ACTIVE");
        position(u,a,"shop:residence:SONGPA-APT1-5","world",124.5,119.7);
        assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("status","ACTIVE");
        userEnters(u,h);position(u,a,"space:"+h.space(),"world",124.5,119.7);
        assertThat(report(a,id,"ENTER_HOME",1).status()).isEqualTo(200);
        var entered=jdbc.queryForObject("SELECT entered_at FROM player_space_presence WHERE player_id=?",java.sql.Timestamp.class,a.id());
        assertThat(report(a,id,"ENTER_HOME",1).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT entered_at FROM player_space_presence WHERE player_id=?",java.sql.Timestamp.class,a.id())).isEqualTo(entered);
        position(u,a,"space:"+h.space(),"space:"+h.space(),0,0);
        var indoor=get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1");assertThat(indoor.child("homeState")).containsEntry("inside",true);assertThat(indoor.child("self")).containsEntry("place","space:"+h.space());
        assertThat(report(a,id,"DONE",1).status()).isEqualTo(409);
        // UI close/reopen creates a fresh conversation, never a second movement owner.
        assertThat(open(u,a)).isNotBlank();
        assertThat(say(u,open(u,a),"물고기 보여줘").body()).containsEntry("source","inventory_ledger");
        post(u,"/api/v1/agent-conversations/interactions/"+id+"/cancel",Map.of());
        assertThat(report(a,id,"ENTER_HOME",1).body()).containsEntry("code","INTERACTION_CLOSED");
        assertThat(report(a,id,"STOP",1).body()).containsEntry("code","NOT_STOPPED");
        var exit=report(a,id,"EXIT_HOME",1);assertThat(exit.status()).as(exit.body().toString()).isEqualTo(200);assertThat(exit.child("returnPosition")).containsEntry("x",124.5);
        position(u,a,"space:"+h.space(),"world",124.5,119.7);assertThat(report(a,id,"STOP",1).body()).containsEntry("state","CANCELLED");
        // A late exit from this old visit cannot erase a new visit to the same room.
        userEnters(a,h);assertThat(report(a,id,"EXIT_HOME",1).body()).containsEntry("code","HOME_ENTRY_CHANGED");
        assertThat(jdbc.queryForObject("SELECT space_id FROM player_space_presence WHERE player_id=?",UUID.class,a.id())).isEqualTo(h.space());
    }
    @Test void followGoesHomeTogetherAndTheConversationOutlivesTheVisitThenTheResidentFollowsAgain()throws Exception{
        User u=create(false),a=create(true);ready(u,a);Home h=home(u,"같이 집",true);position(u,a,"world","world",124.5,119.7);
        UUID id=pause(u,a);String s=session(u);report(a,id,"START",1);
        var follow=say(u,s,"같이 가자");assertThat(follow.child("interaction")).containsEntry("id",id.toString()).containsEntry("mode","follow");
        // "우리 집 가자" while following takes over the same body plan (no "이미 함께하는 일이 있어요").
        var visit=say(u,s,"우리 집 가자");assertThat(visit.status()).as(visit.body().toString()).isEqualTo(200);
        assertThat(visit.child("interaction")).containsEntry("id",id.toString()).containsEntry("mode","home");
        assertThat(interactions.sharedPlaces(u.id(),a.id(),UUID.fromString(s))).containsExactlyInAnyOrder("world","space:"+h.space());
        ApiClient.Res keepalive;
        // The user walks in first: the conversation waits for the resident instead of ending.
        userEnters(u,h);position(u,a,"space:"+h.space(),"world",124.5,119.7);
        keepalive=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s));assertThat(keepalive.status()).as(keepalive.body().toString()).isEqualTo(200);
        assertThat(say(u,s,"들어와").body()).containsEntry("code","AGENT_MOVING");
        assertThat(report(a,id,"ENTER_HOME",1).status()).isEqualTo(200);position(u,a,"space:"+h.space(),"space:"+h.space(),0,0);
        keepalive=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s));assertThat(keepalive.status()).as(keepalive.body().toString()).isEqualTo(200);
        assertThat(say(u,s,"안녕").status()).isEqualTo(200);
        // The user walks out: the visit ends, the conversation does not.
        position(u,a,"world","space:"+h.space(),124.5,119.7);
        assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("reason","USER_LEFT").containsEntry("status","CANCELLED");
        assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).status()).isEqualTo(200);
        assertThat(report(a,id,"EXIT_HOME",1).status()).isEqualTo(200);position(u,a,"world","world",124.5,119.7);
        assertThat(report(a,id,"STOP",1).body()).containsEntry("stopped",true);
        assertThat(post(a,"/api/v1/agent/heartbeat",Map.of("activity","explore","state","free","place","world","fencingToken",1)).status()).isEqualTo(200);
        keepalive=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s));assertThat(keepalive.status()).as(keepalive.body().toString()).isEqualTo(200);
        // Outside again the same conversation calls the resident once more, so it follows the user (not the door).
        assertThat(keepalive.child("interaction")).containsEntry("mode","conversation").containsEntry("state","PROPOSED");
        assertThat(keepalive.child("interaction").get("id")).isNotEqualTo(id.toString());
    }
    @Test void demoFollowerWalksIntoAFriendsHomeTheUserEnteredFirst()throws Exception{
        User u=create(false),a=create(true),friend=create(false);ready(u,a);Home h=home(friend,"주현 집",true);position(u,a,"world","world",124.5,119.7);
        UUID id=call(u,a);String s=session(u);report(a,id,"START",1);
        assertThat(say(u,s,"같이 가자").child("interaction")).containsEntry("id",id.toString()).containsEntry("mode","follow");
        interactions.demo(com.ssafy.seoulisland.demo.CompanionDemo.of(true));
        try{
            // 사용자가 친구 집에 먼저 들어감: 따라오던 주민이 같은 계획 그대로 그 집 방문으로 이어 간다 (주인이 누구든).
            userEnters(u,h);position(u,a,"space:"+h.space(),"world",124.5,119.7);
            var keepalive=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s));assertThat(keepalive.status()).as(keepalive.body().toString()).isEqualTo(200);
            var visit=get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1");
            assertThat(visit.body()).as(visit.body().toString()).containsEntry("status","ACTIVE").containsEntry("mode","home");
            assertThat(visit.child("home")).containsEntry("spaceId",h.space().toString()).containsEntry("ownerId",friend.id().toString());
            assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).status()).isEqualTo(200);
            assertThat(report(a,id,"ENTER_HOME",1).status()).isEqualTo(200);position(u,a,"space:"+h.space(),"space:"+h.space(),0,0);
            assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").child("homeState")).containsEntry("inside",true);
            assertThat(post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s)).status()).isEqualTo(200);
            assertThat(say(u,s,"안녕").status()).isEqualTo(200);
        }finally{interactions.demo(com.ssafy.seoulisland.demo.CompanionDemo.of(false));}
    }
    @Test void withoutTheDemoAFriendsHomeIsNotJoined()throws Exception{
        User u=create(false),a=create(true),friend=create(false);ready(u,a);Home h=home(friend,"친구 집",true);position(u,a,"world","world",124.5,119.7);
        UUID id=call(u,a);String s=session(u);report(a,id,"START",1);say(u,s,"같이 가자");
        userEnters(u,h);position(u,a,"space:"+h.space(),"world",124.5,119.7);
        post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s));
        assertThat(interactions.sharedPlaces(u.id(),a.id(),UUID.fromString(s))).doesNotContain("space:"+h.space());
    }
    @Test void anotherPlaceWithoutAVisitTogetherKeepsTheConversationWaiting()throws Exception{
        User u=create(false),a=create(true);ready(u,a);Home h=home(u,"혼자 집",true);position(u,a,"world","world",124.5,119.7);
        pause(u,a);String s=session(u);
        assertThat(interactions.sharedPlaces(u.id(),a.id(),UUID.fromString(s))).isEmpty();
        userEnters(u,h);position(u,a,"space:"+h.space(),"world",124.5,119.7);
        var kept=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",s));
        assertThat(kept.status()).as(kept.body().toString()).isEqualTo(200);
        assertThat(kept.body()).containsEntry("sessionId",s).doesNotContainKey("pauseError");
    }
    @Test void revokedHomePermissionAndUserExitDoNotLeaveAnUncancelableVisit()throws Exception{
        User u=create(false),a=create(true);ready(u,a);Home h=home(u,"권한 집",true);position(u,a,"world","world",124.5,119.7);
        // Exercise permission/exit state, independently of host load and the separate network timeout tests.
        interactions.clock(Clock.fixed(Instant.now(),ZoneOffset.UTC));
        var p=say(u,open(u,a),"내 집 가자");UUID id=UUID.fromString(p.child("interaction").get("id").toString());report(a,id,"START",1);
        userEnters(u,h);position(u,a,"space:"+h.space(),"world",124.5,119.7);report(a,id,"ENTER_HOME",1);position(u,a,"space:"+h.space(),"space:"+h.space(),0,0);
        get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1");
        jdbc.update("UPDATE property_parcels SET property_class='WORKSHOP' WHERE id=(SELECT parcel_id FROM property_instances WHERE owned_asset_id=(SELECT property_asset_id FROM space_instances WHERE id=?))",h.space());
        assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("reason","PERMISSION_CHANGED").containsEntry("state","CLEANUP_REQUIRED");
        assertThat(report(a,id,"EXIT_HOME",1).status()).isEqualTo(200);position(u,a,"world","world",124.5,119.7);
        assertThat(report(a,id,"STOP",1).body()).containsEntry("status","FAILED");
        jdbc.update("UPDATE property_parcels SET property_class='APARTMENT' WHERE id=(SELECT parcel_id FROM property_instances WHERE owned_asset_id=(SELECT property_asset_id FROM space_instances WHERE id=?))",h.space());
        UUID next=UUID.fromString(say(u,open(u,a),"내 집 가자").child("interaction").get("id").toString());report(a,next,"START",1);
        position(u,a,"space:"+h.space(),"world",124.5,119.7);report(a,next,"ENTER_HOME",1);position(u,a,"space:"+h.space(),"space:"+h.space(),0,0);get(a,"/api/v1/agent/interactions/"+next+"?fencingToken=1");
        position(u,a,"shop:home","space:"+h.space(),0,0);
        assertThat(get(a,"/api/v1/agent/interactions/"+next+"?fencingToken=1").body()).containsEntry("reason","USER_LEFT").containsEntry("status","CANCELLED");
        assertThat(report(a,next,"EXIT_HOME",1).status()).isEqualTo(200);
    }
    @Test void fishSpeechReadsOnlyThisAisCurrentOwnedInventory(){
        User u=create(false),a=create(true),b=create(true);
        java.util.function.BiFunction<User,String,UUID> fish=(owner,status)->{
            UUID id=UUID.randomUUID();jdbc.update("INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,status,caught_at,sold_at,sold_price) VALUES (?, ?, (SELECT code FROM fish_species ORDER BY code LIMIT 1), 17, ?,now(),CASE WHEN ?='SOLD' THEN now() END,CASE WHEN ?='SOLD' THEN 10 END)",id,owner.id(),status,status,status);return id;};
        fish.apply(b,"OWNED");fish.apply(u,"OWNED");
        var none=knowledge.answer(a.id(),u.id(),UUID.randomUUID(),"물고기 보여줘",false,"",0,"world");assertThat(none.reply()).contains("없어");
        UUID own=fish.apply(a,"OWNED");fish.apply(a,"SOLD");
        var yes=knowledge.answer(a.id(),u.id(),UUID.randomUUID(),"물고기 자랑해봐",true,"",0,"world");assertThat(yes.reply()).contains("1마리","17cm");assertThat(yes.source()).isEqualTo("inventory_ledger");
        Home storage=home(a,"수족관 집",true);jdbc.update("UPDATE sea_fish_catches SET status='AQUARIUM',aquarium_space_id=? WHERE id=?",storage.space(),own);
        assertThat(knowledge.answer(a.id(),u.id(),UUID.randomUUID(),"물고기 보여줘",true,"",0,"world").reply()).contains("없어요");
        jdbc.update("UPDATE sea_fish_catches SET status='OWNED',aquarium_space_id=NULL WHERE id=?",own);
        jdbc.update("UPDATE sea_fish_catches SET status='SOLD',sold_at=now(),sold_price=10 WHERE id=?",own);
        assertThat(knowledge.answer(a.id(),u.id(),UUID.randomUUID(),"물고기 보여줘",true,"",0,"world").reply()).contains("없어요");
    }
    @Test void homeMoveAndResizeInvalidateTheCapturedDoorBeforeEntry(){
        User u=create(false),a=create(true);Home h=home(u,"움직일 집",true);
        jdbc.update("INSERT INTO home_placements(property_asset_id,x,z,rot,roof_color,wall_color,x0,z0,x1,z1) VALUES (?,1000,1000,0,'red','white',999,999,1001,1001)",h.asset());
        var captured=homes.resolve(u.id(),a.id(),"내 집",null).home();assertThat(homes.valid(u.id(),a.id(),captured)).isTrue();
        jdbc.update("UPDATE home_placements SET x=1003,rot=1,revision=revision+1 WHERE property_asset_id=?",h.asset());assertThat(homes.valid(u.id(),a.id(),captured)).isFalse();
        var moved=homes.resolve(u.id(),a.id(),"내 집",null).home();assertThat(homes.valid(u.id(),a.id(),moved)).isTrue();
        jdbc.update("UPDATE space_instances SET home_level=2 WHERE id=?",h.space());assertThat(homes.valid(u.id(),a.id(),moved)).isFalse();
    }
    @Test void earlyUserEntryWaitsForWalkingAiAndEachReentryHasItsOwnBoundedWindow(){
        User u=create(false),a=create(true);Home h=home(u,"입장 대기 집",true);
        Map<String,Object> meta=new LinkedHashMap<>();meta.put("home",homes.resolve(u.id(),a.id(),"내 집",null).home());
        var now=Instant.now();var walking=resident(a,90,100);
        var corridor=new Island.ConversationResident(u.id(),"u","사용자","shop:residence:SONGPA-APT1-3",0,0,u.login());
        assertThat(homes.invalid(u.id(),a.id(),meta,corridor,walking,now)).isNull();
        assertThat(homes.invalid(u.id(),a.id(),meta,corridor,walking,now.plusSeconds(121))).isEqualTo("ENTRY_FAILED");
        assertThat(homes.invalid(u.id(),a.id(),meta,resident(u,91,100),walking,now.plusSeconds(122))).isNull();assertThat(meta).doesNotContainKey("homeTransitionAt");
        assertThat(homes.invalid(u.id(),a.id(),meta,corridor,walking,now.plusSeconds(123))).isNull();
        assertThat(meta).containsEntry("homeTransitionAt",now.plusSeconds(123).toString());
        var other=new Island.ConversationResident(u.id(),"u","사용자","shop:residence:SONGPA-OFT1-3",0,0,u.login());
        assertThat(homes.invalid(u.id(),a.id(),meta,other,walking,now)).isEqualTo("SPACE_CHANGED");
    }
    @Test void aiDrivingResolvesMyHomeThroughCurrentOwnershipAndRechecksItDuringTheRide()throws Exception{
        User u=create(false),a=create(true),v=create(false);ready(u,a);Home h=home(u,"차량 목적지 집",true);UUID c=car(a);
        vehicleLive.set(Map.of(u.id(),vehicle(u,null,false,null,List.of()),a.id(),vehicle(a,c,false,null,List.of())));
        String session=open(u,a);assertThat(say(u,session,"나 좀 태워줘").body()).containsEntry("state","NEEDS_CONFIRMATION");
        var p=say(u,session,"내 집");assertThat(p.status()).as(p.body().toString()).isEqualTo(200);UUID id=UUID.fromString(p.child("interaction").get("id").toString());
        var runner=get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1");assertThat(runner.child("destination")).containsEntry("code","home:"+h.asset());assertThat(runner.body()).containsEntry("mode","ride_agent_driver");
        assertThat(report(a,id,"START",1).status()).isEqualTo(200);
        jdbc.update("UPDATE owned_assets SET owner_player_id=? WHERE id=?",v.id(),h.asset());
        assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("reason","PERMISSION_CHANGED");
    }

    @Test void racingCallersEndWithOneOwnerAndAtMostOneOpenCall()throws Exception{
        User u=create(false),v=create(false),a=create(true);ready(u,a);
        live.set(List.of(resident(u,0,0),resident(v,1,0),resident(a,2,0)));
        var start=new CountDownLatch(1);var pool=Executors.newFixedThreadPool(2);
        try{
            var ru=pool.submit(()->{start.await();return post(u,"/api/v1/agent-conversations/session",Map.of("targetId",a.id()));});
            var rv=pool.submit(()->{start.await();return post(v,"/api/v1/agent-conversations/session",Map.of("targetId",a.id()));});start.countDown();
            var results=List.of(ru.get(15,TimeUnit.SECONDS),rv.get(15,TimeUnit.SECONDS));
            assertThat(results).allMatch(r->r.status()==200);
            assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_social_plans WHERE interaction->>'agentId'=? AND status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE')",Integer.class,a.id().toString())).isLessThanOrEqualTo(1);
            // the server decided one owner: its keepalive works, the other is told the resident went to another caller
            var ku=post(u,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",results.get(0).body().get("sessionId")));
            var kv=post(v,"/api/v1/agent-conversations/keepalive",Map.of("sessionId",results.get(1).body().get("sessionId")));
            assertThat(List.of(ku.status(),kv.status())).containsExactlyInAnyOrder(200,409);
            int owner=ku.status()==200?0:1;var kept=owner==0?ku:kv;
            UUID id=UUID.fromString(kept.child("interaction").get("id").toString());
            assertThat(post(owner==0?v:u,"/api/v1/agent-conversations/interactions/"+id+"/cancel",Map.of()).status()).isEqualTo(403);
            assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("state","PROPOSED");
        }finally{pool.shutdownNow();}
    }

    // 더블클릭 동행 (2026-11-19 핫픽스): 모든 유저 · 아무 주민 · 말 없이 따라옴 · 인사 · 주민 1명당 유저 1명 · 동시 상한
    @Test void anyUserDoubleClickStartsASilentFollow(){
        User u=create(false),a=create(true);ready(u,a);
        var r=post(u,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",a.id()));
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        assertThat(r.body()).containsEntry("silent",true).containsEntry("quiet",true).containsEntry("playerId",a.id().toString());
        assertThat(r.body().get("interaction")).isNotNull();
        // 2026-11-19: 인사 없이 말없이 온다
        verify(island,never()).conversationSay(any(),argThat(x->x!=null && x.playerId().equals(a.id())),any(),eq(true),any(),any());
        // 이름 부르기는 아무 일도 없다 (섬 채팅으로 그냥 나감)
        var called=post(u,"/api/v1/agent-conversations/address",Map.of("text","동행"+a.login().substring(2,6)+"아 안녕"));
        assertThat(called.status()).isEqualTo(200);assertThat(called.body()).containsEntry("handled",false);
        // 같은 동행에서 차 · 집 요청도 시연 계정이 아니어도 된다 (권한 거절 403 이 아님)
        assertThat(post(u,"/api/v1/agent-conversations/scripted-ride",Map.of()).status()).isNotEqualTo(403);
    }
    @Test void anyFollowedAgentJoinsTheRelayAndLeavesSeatsForHumanGuests(){
        User u=create(false),a=create(true),guest=create(false);ready(u,a);
        assertThat(post(u,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",a.id())).status()).isEqualTo(200);
        var room=post(u,"/api/v1/stairs/rooms",Map.of("name","동행 계단", "size",2));
        assertThat(room.status()).as(room.body().toString()).isEqualTo(200);String id=room.body().get("id").toString();
        var joined=post(u,"/api/v1/agent-conversations/follow-stairs",Map.of());
        assertThat(joined.status()).as(joined.body().toString()).isEqualTo(200);
        assertThat(joined.body().get("players").toString()).contains(a.id().toString());
        var human=post(guest,"/api/v1/stairs/rooms/"+id+"/join",Map.of("team",1));
        assertThat(human.status()).as(human.body().toString()).isEqualTo(200);
        assertThat(human.body().get("players").toString()).contains(a.id().toString(),guest.id().toString());
    }
    // 2026-11-22 시연: 나현이 아닌 동행 주민도 시연 계정이 들어간 레이싱 랭크방에 서버 선수로 따라 들어온다
    @Test void anyFollowedAgentJoinsTheRacingRoomEvenRanked(){
        User u=create(false),a=create(true);ready(u,a);
        jdbc.update("UPDATE accounts SET role='ADMIN' WHERE id=(SELECT account_id FROM players WHERE id=?)",u.id());
        assertThat(post(u,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",a.id())).status()).isEqualTo(200);
        var room=post(u,"/api/v1/racing/rooms",Map.of("kind","RANKED","tier","silver","capacity",4,"carId","kart-red","carKey","default",
                "stats",Map.of("topSpeed",40,"acceleration",40,"cornering",40,"braking",40,"control",40)));
        assertThat(room.status()).as(room.body().toString()).isEqualTo(200);
        var joined=post(u,"/api/v1/agent-conversations/scripted-race",Map.of());
        assertThat(joined.status()).as(joined.body().toString()).isEqualTo(200);
        assertThat(joined.body().get("players").toString()).contains(a.id().toString(),"동행"+a.login().substring(2,6));
        post(u,"/api/v1/racing/rooms/"+room.body().get("id")+"/leave",Map.of());
    }
    @Test void aFollowedResidentIsNotTakenByAnotherUserAndTheIslandCapHolds(){
        User u=create(false),v=create(false),a=create(true),b=create(true);
        live.set(List.of(resident(u,0,0),resident(v,1,0),resident(a,2,0),resident(b,3,0)));
        for(User agent:List.of(a,b)){
            assertThat(post(agent,"/api/v1/agent/lease",Map.of("holder","interaction-test","ttlSeconds",600)).status()).isEqualTo(200);
            assertThat(post(agent,"/api/v1/agent/heartbeat",Map.of("activity","explore","state","free","place","world","fencingToken",1)).status()).isEqualTo(200);
        }
        assertThat(post(u,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",a.id())).status()).isEqualTo(200);
        var taken=post(v,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",a.id()));
        assertThat(taken.status()).isEqualTo(409);assertThat(taken.body().toString()).contains("AGENT_TAKEN");
        int before=conversations.followMaxActive;
        try{
            conversations.followMaxActive=1;
            var full=post(v,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",b.id()));
            assertThat(full.status()).isEqualTo(429);assertThat(full.body().toString()).contains("FOLLOW_BUSY");
            // 이미 동행 중인 유저가 다른 주민으로 바꾸는 건 상한에 걸리지 않는다
            assertThat(post(u,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",b.id())).status()).isEqualTo(200);
        }finally{conversations.followMaxActive=before;}
    }
    @Test void turningTheFollowSwitchOffRestoresThePresenterOnlyRule(){
        User u=create(false),a=create(true);ready(u,a);
        boolean before=conversations.followEnabled;
        try{
            conversations.followEnabled=false;
            var r=post(u,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",a.id()));
            assertThat(r.status()).isEqualTo(403);assertThat(r.body().toString()).contains("SCRIPTED_COMPANION_FORBIDDEN");
        }finally{conversations.followEnabled=before;}
    }

    // 나현(고정 낚시 주민)은 다시 더블클릭으로 동행을 끝내면 끝인사(FAREWELL) → 실행기가 바로 낚시 자리로. 다른 주민은 그 자리에 멈춤(RELEASED)
    @Test void dismissingNahyunSendsHerBackToFishingWhileOthersStay(){
        User u=create(false),a=create(true),n=create(true);
        live.set(List.of(resident(u,0,0),resident(a,2,0),resident(n,3,0)));
        for(User agent:List.of(a,n)){
            assertThat(post(agent,"/api/v1/agent/lease",Map.of("holder","interaction-test","ttlSeconds",600)).status()).isEqualTo(200);
            assertThat(post(agent,"/api/v1/agent/heartbeat",Map.of("activity","explore","state","free","place","world","fencingToken",1)).status()).isEqualTo(200);
        }
        String nahyun=ScriptedCompanionPolicy.NAHYUN_LOGIN_ID;
        jdbc.update("UPDATE agent_cards SET enabled=false,login_id=login_id||'-old'||floor(random()*1e9)::text WHERE login_id=?",nahyun);
        jdbc.update("UPDATE agent_cards SET login_id=? WHERE login_id=?",nahyun,n.login());
        jdbc.update("UPDATE auth_identities SET provider_subject=? WHERE provider='LOCAL' AND provider_subject=?",nahyun,n.login());
        try{
            assertThat(reasonAfterDismiss(u,a)).isEqualTo("RELEASED");
            verify(island,never()).agentEmote(eq(a.id()),any());
            assertThat(reasonAfterDismiss(u,n)).isEqualTo("FAREWELL");
            // 2026-11-20: 나현은 따라올 때 한 번 · 보낼 때 한 번 손 흔들어 인사
            verify(island,times(2)).agentEmote(n.id(),"wave");
        }finally{
            jdbc.update("UPDATE auth_identities SET provider_subject=? WHERE provider='LOCAL' AND provider_subject=?",n.login(),nahyun);
            jdbc.update("UPDATE agent_cards SET login_id=? WHERE login_id=?",n.login(),nahyun);
        }
    }
    String reasonAfterDismiss(User u,User agent){
        var r=post(u,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",agent.id()));
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        String id=r.child("interaction").get("id").toString(),session=r.body().get("sessionId").toString();
        assertThat(post(u,"/api/v1/agent-conversations/close",Map.of("sessionId",session,"release",true,"stay",true)).status()).isBetween(200,299);
        return String.valueOf(get(agent,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body().get("reason"));
    }

    // 2026-11-20 시연: 관리자 계정이면 모두 시연 진행자 (닉네임 흉내로는 안 됨) · 나현은 한 번에 한 사람만
    void makeAdmin(User u){jdbc.update("UPDATE accounts SET role='ADMIN' WHERE id=(SELECT account_id FROM players WHERE id=?)",u.id());}
    void asNahyun(User n,Runnable body){
        String nahyun=ScriptedCompanionPolicy.NAHYUN_LOGIN_ID;
        jdbc.update("UPDATE agent_cards SET enabled=false,login_id=login_id||'-old'||floor(random()*1e9)::text WHERE login_id=?",nahyun);
        jdbc.update("UPDATE agent_cards SET login_id=? WHERE login_id=?",nahyun,n.login());
        jdbc.update("UPDATE auth_identities SET provider_subject=? WHERE provider='LOCAL' AND provider_subject=?",nahyun,n.login());
        try{body.run();}
        finally{
            jdbc.update("UPDATE auth_identities SET provider_subject=? WHERE provider='LOCAL' AND provider_subject=?",n.login(),nahyun);
            jdbc.update("UPDATE agent_cards SET login_id=? WHERE login_id=?",n.login(),nahyun);
        }
    }
    @Test void adminAccountsArePresentersButOrdinaryUsersAreNot(){
        User admin=create(false),plain=create(false),a=create(true);
        live.set(List.of(resident(admin,0,0),resident(plain,1,0),resident(a,2,0)));
        assertThat(post(a,"/api/v1/agent/lease",Map.of("holder","interaction-test","ttlSeconds",600)).status()).isEqualTo(200);
        assertThat(post(a,"/api/v1/agent/heartbeat",Map.of("activity","explore","state","free","place","world","fencingToken",1)).status()).isEqualTo(200);
        makeAdmin(admin);
        boolean before=conversations.followEnabled;
        try{
            conversations.followEnabled=false;
            var denied=post(plain,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",a.id()));
            assertThat(denied.status()).isEqualTo(403);assertThat(denied.body().toString()).contains("SCRIPTED_COMPANION_FORBIDDEN");
            var allowed=post(admin,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",a.id()));
            assertThat(allowed.status()).as(allowed.body().toString()).isEqualTo(200);
            assertThat(post(plain,"/api/v1/agent-conversations/scripted-stairs",Map.of()).status()).isEqualTo(403);
            assertThat(post(admin,"/api/v1/agent-conversations/scripted-stairs",Map.of()).status()).isNotEqualTo(403);
        }finally{conversations.followEnabled=before;}
    }
    @Test void nahyunFollowsOnlyOnePresenterAtATime(){
        User first=create(false),second=create(false),n=create(true);
        live.set(List.of(resident(first,0,0),resident(second,1,0),resident(n,2,0)));
        assertThat(post(n,"/api/v1/agent/lease",Map.of("holder","interaction-test","ttlSeconds",600)).status()).isEqualTo(200);
        assertThat(post(n,"/api/v1/agent/heartbeat",Map.of("activity","explore","state","free","place","world","fencingToken",1)).status()).isEqualTo(200);
        makeAdmin(first);makeAdmin(second);
        asNahyun(n,()->{
            var r=post(first,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",n.id()));
            assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
            assertThat(r.body()).containsEntry("quiet",true); // 2026-11-20: 시연 동행도 섬 채팅 그대로
            var taken=post(second,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",n.id()));
            assertThat(taken.status()).isEqualTo(409);assertThat(taken.body().toString()).contains("AGENT_TAKEN");
        });
    }
    @Test void nahyunWavesWhenTheFollowStartsAndOtherResidentsDoNot(){
        User u=create(false),a=create(true),n=create(true);
        live.set(List.of(resident(u,0,0),resident(a,2,0),resident(n,3,0)));
        for(User agent:List.of(a,n)){
            assertThat(post(agent,"/api/v1/agent/lease",Map.of("holder","interaction-test","ttlSeconds",600)).status()).isEqualTo(200);
            assertThat(post(agent,"/api/v1/agent/heartbeat",Map.of("activity","explore","state","free","place","world","fencingToken",1)).status()).isEqualTo(200);
        }
        var other=post(u,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",a.id()));
        assertThat(other.status()).isEqualTo(200);assertThat(other.body()).doesNotContainKey("demoCompanion");
        verify(island,never()).agentEmote(eq(a.id()),any());
        asNahyun(n,()->{
            var r=post(u,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",n.id()));
            assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
            assertThat(r.body()).containsEntry("demoCompanion",true);
            verify(island,times(1)).agentEmote(n.id(),"wave");
            // 이미 따라오는 중에 같은 요청이 다시 와도 다시 인사하지 않는다
            assertThat(post(u,"/api/v1/agent-conversations/scripted-follow",Map.of("targetId",n.id())).status()).isEqualTo(200);
            verify(island,times(1)).agentEmote(n.id(),"wave");
        });
    }
    // 2026-11-20: 시연 NPC 종빈 · 현민 더블클릭도 관리자(시연 진행자)만
    @Test void onlyPresentersMayCallTheDemoNpcs(){
        User admin=create(false),plain=create(false);
        live.set(List.of(resident(admin,0,0),resident(plain,1,0)));
        makeAdmin(admin);
        var denied=post(plain,"/api/v1/demo-trio/hyunmin/toggle",Map.of());
        assertThat(denied.status()).isEqualTo(403);assertThat(denied.body().toString()).contains("SCRIPTED_COMPANION_FORBIDDEN");
        var far=post(admin,"/api/v1/demo-trio/hyunmin/toggle",Map.of());
        assertThat(far.status()).as(far.body().toString()).isEqualTo(409);assertThat(far.body().toString()).contains("AGENT_NOT_NEAR");
        assertThat(post(admin,"/api/v1/demo-trio/nobody/toggle",Map.of()).status()).isEqualTo(404);
    }
}
