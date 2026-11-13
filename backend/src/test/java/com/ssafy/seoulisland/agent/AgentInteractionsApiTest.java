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

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={"app.agents.conversation.interactions-enabled=true"})
@ActiveProfiles("test")
@ContextConfiguration(initializers={PostgresInitializer.class,S3MockInitializer.class})
class AgentInteractionsApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired AgentInteractions interactions;
    @MockitoBean Island island;
    @MockitoBean AgentRoster roster;
    @MockitoBean NpcThinkBridge brain;
    final AtomicReference<List<Island.ConversationResident>> live=new AtomicReference<>();
    final AtomicReference<Map<UUID,Island.ConversationVehicle>> vehicleLive=new AtomicReference<>(Map.of());
    record User(UUID id,String login,String cookie) {}
    ApiClient api(){return new ApiClient(port);}
    User create(boolean agent){
        String login="ix"+UUID.randomUUID().toString().replace("-","").substring(0,12),name="동행"+login.substring(2,6);
        if(agent)jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))",login,name,"{}");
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
        when(island.conversationAllowed(any())).thenReturn(true);when(island.conversationExchange(any(),any(),any(),any(),any())).thenReturn(true);
        when(roster.dutyOf(any())).thenReturn(new AgentRoster.Duty(true,null,"test"));
    }
    UUID car(User owner){
        UUID op=UUID.randomUUID(),id=UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,'SEED',?,?,'COMMITTED')",op,owner.id(),"seed-"+op,"0".repeat(64));
        jdbc.update("INSERT INTO drawn_vehicles(id,owner_player_id,name,generator_version,mesh_json,look_json,model_code,business_operation_id) VALUES (?,?,'test',1,'{}','{}','open-common',?)",id,owner.id(),op);
        jdbc.update("INSERT INTO player_driving_licenses(player_id) VALUES (?)",owner.id());
        assertThat(api().send("PUT","/api/v1/me/drawn-vehicles/"+id+"/active",null,owner.cookie()).status()).isEqualTo(200);return id;
    }
    void friends(User u,User a){jdbc.update("INSERT INTO friendships(requester_id,addressee_id,status,accepted_at) VALUES (?,?,'ACCEPTED',now())",u.id(),a.id());}
    Island.ConversationVehicle vehicle(User who,UUID car,boolean driving,UUID driver,List<UUID> riders){
        var r=live.get().stream().filter(x->x.playerId().equals(who.id())).findFirst().orElseThrow();
        return new Island.ConversationVehicle(who.id(),r.publicId(),r.connection(),r.place(),r.x(),r.z(),0,null,car,false,driving,driving,driver,who.id(),riders);
    }
    @Test void vehicleRoleAndDestinationNeedConfirmationAndActualBoardingArrivalAndAlighting()throws Exception{
        User u=create(false),a=create(true);ready(u,a);UUID car=car(a);vehicleLive.set(Map.of(u.id(),vehicle(u,null,false,null,List.of()),a.id(),vehicle(a,car,false,null,List.of())));
        String s=open(u,a);
        assertThat(say(u,s,"같이 타자").body()).containsEntry("state","NEEDS_CONFIRMATION");
        assertThat(say(u,s,"네가 운전해").body().get("reply").toString()).contains("어디");
        assertThat(say(u,s,"경복궁").body()).containsEntry("code","FRIEND_REQUIRED");friends(u,a);
        var proposal=say(u,s,"경복궁까지 태워 줄래?");assertThat(proposal.status()).as(proposal.body().toString()).isEqualTo(200);assertThat(proposal.body()).containsEntry("role","user_passenger");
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
    @Test void passengerCannotAcknowledgeCleanupWhileStillSeatedAndCannotStartASecondRide()throws Exception{
        User u=create(false),a=create(true);ready(u,a);friends(u,a);UUID car=car(u);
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
    @Test void ownershipAndFriendRevocationFailWithoutAFalseVehicleCompletion()throws Exception{
        User u=create(false),a=create(true);ready(u,a);friends(u,a);UUID car=car(a);
        vehicleLive.set(Map.of(u.id(),vehicle(u,null,false,null,List.of()),a.id(),vehicle(a,car,false,null,List.of())));
        var proposal=say(u,open(u,a),"경복궁으로 태워줘");UUID id=UUID.fromString(proposal.child("interaction").get("id").toString());report(a,id,"START",1);
        jdbc.update("UPDATE drawn_vehicles SET deleted_at=now() WHERE id=?",car);
        var failed=get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1");
        assertThat(failed.body()).containsEntry("status","FAILED").containsEntry("reason","VEHICLE_CHANGED");assertThat(report(a,id,"DONE",1).status()).isEqualTo(409);
        report(a,id,"STOP",1);jdbc.update("UPDATE drawn_vehicles SET deleted_at=NULL WHERE id=?",car);
        var next=say(u,open(u,a),"경복궁으로 태워줘");UUID nextId=UUID.fromString(next.child("interaction").get("id").toString());
        jdbc.update("DELETE FROM friendships WHERE requester_id=? AND addressee_id=?",u.id(),a.id());
        assertThat(get(a,"/api/v1/agent/interactions/"+nextId+"?fencingToken=1").body()).containsEntry("reason","PERMISSION_CHANGED");
    }
    @AfterEach void restore(){interactions.clock(Clock.systemUTC());}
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
        User u=create(false),a=create(true);ready(u,a);UUID old=propose(u,a);open(u,a);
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
        interactions.clock(Clock.offset(Clock.systemUTC(),Duration.ofSeconds(46)));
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
        assertThat(say(u,s,"우리 집 가자").body()).containsEntry("state","NEEDS_CONFIRMATION");
        var proposal=say(u,s,"경복궁");assertThat(proposal.status()).isEqualTo(200);UUID id=UUID.fromString(proposal.child("interaction").get("id").toString());
        assertThat(report(a,id,"START",1).body()).containsEntry("status","ACTIVE");
        assertThat(report(a,id,"DONE",1).body()).containsEntry("code","NOT_ARRIVED");
        live.set(List.of(resident(u,1,-23),resident(a,1,-23)));
        assertThat(report(a,id,"DONE",1).body()).containsEntry("status","DONE");
        assertThat(get(u,"/api/v1/agent-conversations/interactions/"+id).body().get("reply").toString()).contains("도착");
    }

    @Test void racingUsersCannotOwnTheSameBodyOrCancelEachOthersInvitation()throws Exception{
        User u=create(false),v=create(false),a=create(true);ready(u,a);
        live.set(List.of(resident(u,0,0),resident(v,1,0),resident(a,2,0)));
        String su=open(u,a),sv=open(v,a);var start=new CountDownLatch(1);var pool=Executors.newFixedThreadPool(2);
        try{
            var ru=pool.submit(()->{start.await();return say(u,su,"같이 ㄱ?");});
            var rv=pool.submit(()->{start.await();return say(v,sv,"같이 ㄱ?");});start.countDown();
            var results=List.of(ru.get(15,TimeUnit.SECONDS),rv.get(15,TimeUnit.SECONDS));
            assertThat(results.stream().filter(r->"PROPOSED".equals(r.body().get("state"))).count()).isEqualTo(1);
            assertThat(jdbc.queryForObject("SELECT count(*) FROM agent_social_plans WHERE interaction->>'agentId'=? AND status='PROPOSED'",Integer.class,a.id().toString())).isEqualTo(1);
            int winner="PROPOSED".equals(results.get(0).body().get("state"))?0:1;
            UUID id=UUID.fromString(results.get(winner).child("interaction").get("id").toString());
            assertThat(post(winner==0?v:u,"/api/v1/agent-conversations/interactions/"+id+"/cancel",Map.of()).status()).isEqualTo(403);
            assertThat(get(a,"/api/v1/agent/interactions/"+id+"?fencingToken=1").body()).containsEntry("state","PROPOSED");
        }finally{pool.shutdownNow();}
    }
}
