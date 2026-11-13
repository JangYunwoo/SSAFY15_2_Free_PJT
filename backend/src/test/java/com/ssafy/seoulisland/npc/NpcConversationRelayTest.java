package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.*;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import tools.jackson.databind.json.JsonMapper;

class NpcConversationRelayTest {
    final List<String[]> messages=List.of(new String[]{"system","conversation"},new String[]{"user","hello"});
    @Test void optionalConversationRelayLeavesOrdinaryNpcDirect() {
        new ApplicationContextRunner().withPropertyValues("app.npc.mode=direct","app.agents.conversation.relay-enabled=true")
                .withBean(NpcProperties.class,()->new NpcProperties(false,null,null,null,null,null,null,false))
                .withBean(JsonMapper.class,()->JsonMapper.builder().build())
                .withUserConfiguration(OllamaNpcLlm.class,NpcRelay.class,NpcThinkBridge.class)
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    assertThat(context.getBean(NpcLlm.class)).isInstanceOf(OllamaNpcLlm.class);
                    assertThat(context.getBean(NpcRelay.class)).isNotNull();
                    assertThat(context.getBean(NpcThinkBridge.class).converse(messages,Map.of(),Duration.ofMillis(50)).code()).isEqualTo("RELAY_OFFLINE");
                });
    }
    @Test void conversationUsesPlanWorkerWithDistinctPurposeAndBoundedTimeout() throws Exception {
        var relay=NpcRelayTest.relay(Duration.ofSeconds(3));
        var bridge=new NpcThinkBridge(m -> "ordinary NPC");
        bridge.conversationRelay(new StaticListableBeanFactory(Map.of("relay",relay)).getBeanProvider(NpcRelay.class));
        relay.claim("conversation-test",List.of("plan"),Duration.ZERO,Duration.ZERO);
        var result=NpcRelayTest.async(()->bridge.converse(messages,Map.of("model","qwen3:8b","format",Map.of("type","object")),Duration.ofSeconds(2)));
        var job=relay.claim("conversation-test",List.of("plan"),Duration.ZERO,Duration.ofSeconds(1)).orElseThrow();
        assertThat(relay.payload(job)).containsEntry("kind","plan").containsEntry("purpose","agent_conversation_v1").containsEntry("model","qwen3:8b");
        relay.finish(job.id(),"{\"intent\":\"CHAT\",\"replyKey\":\"ACK\"}");
        assertThat(result.get(2,TimeUnit.SECONDS).ok()).isTrue();
        assertThat(bridge.converse(messages,Map.of(),Duration.ofMillis(20)).code()).isEqualTo("MODEL_TIMEOUT");
        assertThat(relay.capacity()).isZero();
    }
}
