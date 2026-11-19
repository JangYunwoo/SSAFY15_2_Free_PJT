package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.npc.NpcThinkBridge;
import com.ssafy.seoulisland.support.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties={"app.agents.conversation.relay-enabled=true","app.npc.mode=direct","app.agents.conversation.reply-delay-min-ms=0","app.agents.conversation.reply-delay-max-ms=0"})
@ActiveProfiles("test")
// Existing memory/relay contract also remains supported when presentation dialogue is switched off.
@org.springframework.test.context.TestPropertySource(properties="app.agents.demo-dialogue.enabled=false")
@ContextConfiguration(initializers={PostgresInitializer.class,S3MockInitializer.class})
class AgentConversationApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired AgentMemory memory;
    @MockitoBean Island island;
    @MockitoBean NpcThinkBridge brain;
    record User(String cookie,UUID id,String login) {}
    ApiClient api(){return new ApiClient(port);}
    User create(boolean agent) {
        String login="cv"+UUID.randomUUID().toString().replace("-","").substring(0,12),name="대화"+login.substring(2,6);
        if(agent)jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))",login,name,"{\"summary\":\"차분함\",\"speech\":\"짧게\"}");
        var client=api();assertThat(client.send("POST","/api/v1/auth/signup",Map.of("loginId",login,"password","testpassword1","nickname",name),null).status()).isBetween(200,299);
        String cookie=client.send("POST","/api/v1/auth/login",Map.of("loginId",login,"password","testpassword1"),null).cookie();
        UUID id=UUID.fromString((String)client.send("GET","/api/v1/me",null,cookie).child("player").get("id"));return new User(cookie,id,login);
    }
    Map<String,String> headers(User user) {
        var c=api().send("GET","/api/v1/auth/csrf",null,user.cookie());
        return Map.of("Cookie",user.cookie(),(String)c.body().get("headerName"),(String)c.body().get("token"));
    }
    Island.ConversationResident r(User user,double x) {return new Island.ConversationResident(user.id(),"m"+user.id(),"대화"+user.login().substring(2,6),"world",x,0,user.login());}
    void postClose(User u,String session){api().sendWithHeaders("POST","/api/v1/agent-conversations/close",Map.of("sessionId",session),headers(u));}
    String open(User u,User a){return (String)api().sendWithHeaders("POST","/api/v1/agent-conversations/session",Map.of("targetId",a.id()),headers(u)).body().get("sessionId");}
    ApiClient.Res say(User u,String session,String text) throws Exception {
        Thread.sleep(710);
        var r=api().sendWithHeaders("POST","/api/v1/agent-conversations/turn",Map.of("sessionId",session,"requestId",UUID.randomUUID(),"text",text),headers(u));
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);return r;
    }
    @Test void groundedMemorySurvivesSessionsCorrectsAndDeletesWithoutCrossAccountRecall() throws Exception {
        User u=create(false),v=create(false),a=create(true),b=create(true);
        when(island.conversationResidents()).thenReturn(List.of(r(u,0),r(v,1),r(a,2),r(b,3)));
        when(island.conversationAllowed(any())).thenReturn(true);when(island.conversationSay(any(),any(),any(),anyBoolean(),any(),any())).thenReturn(true);
        String s=open(u,a);
        assertThat(say(u,s,"나는 낚시가 좋아").body()).containsEntry("trust","claim").containsEntry("by","grounded-prepared");
        assertThat(memory.profileValue(a.id(),u.id(),"preference")).isEqualTo("낚시");
        assertThat(memory.linesFor(a.id(),r(v,0).name(),"취향 이름")).noneMatch(line->line.contains("낚시"));
        s=open(u,a);assertThat(say(u,s,"내 취향 기억해?").body().get("reply").toString()).contains("낚시");
        say(u,s,"아니 난 낚시 말고 축구가 좋아");
        assertThat(say(u,s,"내가 뭘 좋아해?").body().get("reply").toString()).contains("축구").doesNotContain("낚시");
        postClose(u,s);assertThat(say(v,open(v,a),"내 취향 기억해?").body().get("reply").toString()).contains("없어");
        assertThat(say(u,open(u,b),"내 취향 기억해?").body().get("reply").toString()).contains("없어");
        memory.forgetCounterpart(a.id(),u.id());
        postClose(v,open(v,a));assertThat(say(u,open(u,a),"내 취향 기억해?").body().get("reply").toString()).contains("없어");
        assertThat(say(u,open(u,a),"지금 뭐 해?").body().get("reply").toString()).contains("확인하기 어려워");
        verify(brain,never()).converse(anyList(),anyMap(),any());
    }
    @Test void activityChangesFreshnessLeaseAndRoomAreCheckedAtAnswerTime() throws Exception {
        User u=create(false),a=create(true);
        when(island.conversationResidents()).thenReturn(List.of(r(u,0),r(a,2)));
        when(island.conversationAllowed(any())).thenReturn(true);when(island.conversationSay(any(),any(),any(),anyBoolean(),any(),any())).thenReturn(true);
        jdbc.update("INSERT INTO agent_leases(player_id,holder,token,acquired_at,renewed_at,expires_at) VALUES (?,'test',1,now()-interval '5 minutes',now(),now()+interval '5 minutes')",a.id());
        jdbc.update("INSERT INTO agent_heartbeats(player_id,activity,state,place,fencing_token) VALUES (?,'fishing','fishing','world',1)",a.id());
        String s=open(u,a);assertThat(say(u,s,"지금 뭐 해?").body().get("reply").toString()).contains("낚시");
        for(String activity:List.of("story_obj","battle")){
            jdbc.update("INSERT INTO agent_heartbeats(player_id,activity,state,place,fencing_token) VALUES (?,?,'free','world',1)",a.id(),activity);
            assertThat(say(u,s,"지금 뭐 해?").body()).containsEntry("trust","observation");
        }
        jdbc.update("INSERT INTO agent_heartbeats(player_id,activity,state,place,fencing_token) VALUES (?,'fishing','travel','world',1)",a.id());
        assertThat(say(u,s,"지금 뭐 해?").body().get("reply").toString()).contains("이동").doesNotContain("낚시 중");
        jdbc.update("INSERT INTO agent_heartbeats(player_id,activity,state,place,fencing_token) VALUES (?,'explore','free','world',1)",a.id());
        assertThat(say(u,s,"지금 뭐 해?").body().get("reply").toString()).contains("산책").doesNotContain("낚시");
        jdbc.update("UPDATE agent_heartbeats SET at=now()-interval '4 minutes' WHERE player_id=?",a.id());
        assertThat(say(u,s,"지금 뭐 해?").body().get("reply").toString()).contains("확인하기 어려워");
        jdbc.update("UPDATE agent_heartbeats SET at=now(),place='shop:home' WHERE player_id=?",a.id());
        assertThat(say(u,s,"지금 뭐 해?").body().get("reply").toString()).contains("확인하기 어려워");
    }
    @Test void publicationFailureCannotReplayAnOldClaimAfterDeletion() throws Exception {
        User u=create(false),a=create(true);
        when(island.conversationResidents()).thenReturn(List.of(r(u,0),r(a,2)));
        when(island.conversationAllowed(any())).thenReturn(true);when(island.conversationSay(any(),any(),any(),anyBoolean(),any(),any())).thenReturn(false);
        String s=open(u,a);var original=Map.of("sessionId",s,"requestId",UUID.randomUUID(),"text","내 이름은 다영이야");
        var first=api().sendWithHeaders("POST","/api/v1/agent-conversations/turn",original,headers(u));
        // The user's line could not be published, so nothing was executed and the request cannot be replayed later.
        assertThat(first.status()).isEqualTo(409);assertThat(memory.profileValue(a.id(),u.id(),"name")).isNull();
        when(island.conversationSay(any(),any(),any(),anyBoolean(),any(),any())).thenReturn(true);
        say(u,s,"내 기억 지워줘");
        assertThat(memory.profileValue(a.id(),u.id(),"name")).isNull();
        assertThat(api().sendWithHeaders("POST","/api/v1/agent-conversations/turn",original,headers(u)).body()).containsEntry("code","REQUEST_EXPIRED");
        assertThat(memory.profileValue(a.id(),u.id(),"name")).isNull();
    }
    @Test void authenticatedPublicTargetedConversationCannotSpoofOrExecute() {
        User u=create(false),a=create(true),other=create(false);
        when(island.conversationResidents()).thenReturn(List.of(r(u,0),r(a,2),r(other,1)));
        when(island.conversationAllowed(any())).thenReturn(true);
        when(island.conversationSay(any(),any(),any(),anyBoolean(),any(),any())).thenReturn(true);
        var client=api();var h=headers(u);
        assertThat(client.send("GET","/api/v1/agent-conversations/nearby",null,null).status()).isIn(401,403);
        assertThat(client.send("GET","/api/v1/agent-conversations/nearby",null,u.cookie()).list("items")).hasSize(1);
        assertThat(client.send("POST","/api/v1/agent-conversations/session",Map.of("targetId",a.id()),u.cookie()).status()).isEqualTo(403);
        var opened=client.sendWithHeaders("POST","/api/v1/agent-conversations/session",Map.of("targetId",a.id()),h);
        assertThat(opened.status()).isEqualTo(200);String session=(String)opened.body().get("sessionId");
        Map<String,Object> turn=new LinkedHashMap<>(Map.of("sessionId",session,"requestId",UUID.randomUUID(),"text","같이 ㄱ?","playerId",other.id()));
        var result=client.sendWithHeaders("POST","/api/v1/agent-conversations/turn",turn,h);
        assertThat(result.status()).isEqualTo(200);assertThat(result.body()).containsEntry("intent","FOLLOW").containsEntry("state","UNAVAILABLE");
        assertThat(client.sendWithHeaders("POST","/api/v1/agent-conversations/turn",turn,h).body()).isEqualTo(result.body());
        assertThat(client.sendWithHeaders("POST","/api/v1/agent-conversations/turn",turn,headers(other)).status()).isEqualTo(409);
        verify(island,times(2)).conversationSay(any(),any(),any(),anyBoolean(),any(),any());verify(brain,never()).converse(anyList(),anyMap(),any());
        when(island.conversationResidents()).thenReturn(List.of(r(u,0),r(a,90)));
        assertThat(client.sendWithHeaders("POST","/api/v1/agent-conversations/turn",turn,h).status()).isEqualTo(200);
    }
}
