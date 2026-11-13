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
        properties={"app.agents.conversation.relay-enabled=true","app.npc.mode=direct"})
@ActiveProfiles("test")
@ContextConfiguration(initializers={PostgresInitializer.class,S3MockInitializer.class})
class AgentConversationApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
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
    @Test void authenticatedPublicTargetedConversationCannotSpoofOrExecute() {
        User u=create(false),a=create(true),other=create(false);
        when(island.conversationResidents()).thenReturn(List.of(r(u,0),r(a,2),r(other,1)));
        when(island.conversationAllowed(any())).thenReturn(true);
        when(island.conversationExchange(any(),any(),any(),any(),any())).thenReturn(true);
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
        verify(island,times(1)).conversationExchange(any(),any(),any(),any(),any());verify(brain,never()).converse(anyList(),anyMap(),any());
        when(island.conversationResidents()).thenReturn(List.of(r(u,0),r(a,90)));
        assertThat(client.sendWithHeaders("POST","/api/v1/agent-conversations/turn",turn,h).status()).isEqualTo(409);
    }
}
