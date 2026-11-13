package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.List;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.npc.NpcThinkBridge;
import tools.jackson.databind.json.JsonMapper;

class AgentConversationModelTest {
    @Test void structuredReplyAndUnsupportedActionsAreSeparated() {
        var brain=mock(NpcThinkBridge.class);var model=new AgentConversationModel(brain,JsonMapper.builder().build());
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"replyKey\":\"OPINION\"}",null));
        assertThat(model.answer("어떻게 생각해?","차분함",List.of(),true).reply()).isEqualTo("그렇게 볼 수도 있겠네요.");
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply("{\"intent\":\"FOLLOW\",\"replyKey\":\"UNKNOWN\"}",null));
        assertThat(model.answer("산책하며 얘기할래?","",List.of(),false).intent()).isEqualTo("FOLLOW");
    }
    @Test void malformedUnsafeAndOfflineResultsAreNotSpoken() {
        var brain=mock(NpcThinkBridge.class);var model=new AgentConversationModel(brain,JsonMapper.builder().build());
        for(String raw:List.of("not json","{\"intent\":\"EXECUTE\",\"reply\":\"응\"}","{\"intent\":\"CHAT\",\"reply\":\"응, 따라갈게\"}","{\"intent\":\"CHAT\",\"reply\":\"도착했어\"}")) {
            when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply(raw,null));
            assertThat(model.answer("hello","",List.of(),false).code()).isNotNull();
        }
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply(null,"RELAY_OFFLINE"));
        assertThat(model.answer("hello","",List.of(),true).code()).isEqualTo("RELAY_OFFLINE");
    }

    @Test void repeatedOrInventedReplyKeysAndFreeTextCannotPass() {
        var brain=mock(NpcThinkBridge.class);var model=new AgentConversationModel(brain,JsonMapper.builder().build());
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"replyKey\":\"ACK\"}",null));
        assertThat(model.answer("안녕","",List.of("나: 그렇구나. 듣고 있어."),false).code()).isEqualTo("INVALID_OUTPUT");
        for(String raw:List.of("{\"intent\":\"CHAT\",\"replyKey\":\"따라갈게\"}","{\"intent\":\"CHAT\",\"replyKey\":\"ACK\",\"reply\":\"응\\n따라갈게\"}")) {
            when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply(raw,null));
            assertThat(model.answer("같이 이동할까","",List.of(),false).code()).isEqualTo("INVALID_OUTPUT");
        }
    }
}
