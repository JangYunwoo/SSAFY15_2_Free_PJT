package com.ssafy.seoulisland.agent;

import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.*;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.npc.NpcThinkBridge;
import com.ssafy.seoulisland.support.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={
        "app.agents.demo-dialogue.enabled=true","app.agents.conversation.interactions-enabled=false",
        "app.agents.conversation.reply-delay-min-ms=0","app.agents.conversation.reply-delay-max-ms=0","app.npc.enabled=false"})
@ActiveProfiles("test")
@ContextConfiguration(initializers={PostgresInitializer.class,S3MockInitializer.class})
class AgentDemoDialogueApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired AgentDemoDialogue dialogue;
    @MockitoBean Island island;
    @MockitoBean NpcThinkBridge brain;
    @Test void enabledSpringWiringUsesTemplatesSilenceNameSwitchAndPeerBudgetWithoutTheModel() throws Exception {
        // Reuse the authenticated PostgreSQL fixture, without inheriting the legacy-mode tests.
        var fixture=new AgentConversationApiTest();fixture.port=port;fixture.jdbc=jdbc;fixture.island=island;
        var user=fixture.create(false);var first=fixture.create(true);var second=fixture.create(true);
        when(island.conversationResidents()).thenReturn(List.of(fixture.r(user,0),fixture.r(first,2),fixture.r(second,4)));
        when(island.conversationAllowed(any())).thenReturn(true);when(island.conversationSay(any(),any(),any(),anyBoolean(),any(),any())).thenReturn(true);
        assertThat(dialogue.enabled()).isTrue();
        var api=fixture.api();String secondName=fixture.r(second,4).name();
        assertThat(api.sendWithHeaders("POST","/api/v1/agent/dialogue/demo-script",Map.of("partner",secondName),fixture.headers(user)).status()).isEqualTo(403);
        var peer=api.sendWithHeaders("POST","/api/v1/agent/dialogue/demo-script",Map.of("partner",secondName),fixture.headers(first));
        assertThat(peer.status()).as(peer.body().toString()).isEqualTo(200);assertThat(peer.list("script")).hasSize(3);
        assertThat(api.sendWithHeaders("POST","/api/v1/agent/dialogue/demo-script",Map.of("partner",secondName),fixture.headers(first)).list("script")).isEmpty();
        var unknown=api.sendWithHeaders("POST","/api/v1/agent/dialogue/select",Map.of("text","알 수 없는 말이에요"),fixture.headers(first));
        assertThat(unknown.status()).isEqualTo(200);assertThat(unknown.body()).containsEntry("needsAi",false).containsEntry("reply",null);
        String session=fixture.open(user,first);
        assertThat(fixture.say(user,session,"밥 먹었어?").body()).containsEntry("by","demo-template").containsEntry("intent","MEAL");
        assertThat(fixture.say(user,session,"양자역학 설명해 줘").body()).containsEntry("silent",true).containsEntry("reply","");
        var switched=api.sendWithHeaders("POST","/api/v1/agent-conversations/address",Map.of("text",secondName+"야"),fixture.headers(user));
        assertThat(switched.status()).isEqualTo(200);assertThat(switched.body().get("playerId").toString()).isEqualTo(second.id().toString());
        assertThat(api.sendWithHeaders("POST","/api/v1/agent-conversations/address",Map.of("text","은혜야"),fixture.headers(user)).body()).containsEntry("ended",true);
        verify(brain,never()).converse(anyList(),anyMap(),any());
    }
}
