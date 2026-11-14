package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.List;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.npc.NpcThinkBridge;
import tools.jackson.databind.json.JsonMapper;

class AgentConversationModelTest {
    @Test void generatedReplyLengthHasAnExplicitBoundary(){
        var brain=mock(NpcThinkBridge.class);var json=JsonMapper.builder().build();var model=new AgentConversationModel(brain,json);
        for(int length:List.of(120,121)){
            when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply(json.writeValueAsString(java.util.Map.of("intent","CHAT","reply","가".repeat(length))),null));
            var result=model.answer("안녕","",List.of(),true);
            if(length==120)assertThat(result.reply()).hasSize(120);else assertThat(result.code()).isEqualTo("INVALID_OUTPUT");
        }
    }
    @Test void structuredReplyAndUnsupportedActionsAreSeparated() {
        var brain=mock(NpcThinkBridge.class);var model=new AgentConversationModel(brain,JsonMapper.builder().build());
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"그렇게 볼 수도 있겠네요.\"}",null));
        assertThat(model.answer("어떻게 생각해?","차분함",List.of(),true).reply()).isEqualTo("그렇게 볼 수도 있겠네요.");
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply("{\"intent\":\"FOLLOW\",\"reply\":\"그건 잘 모르겠어요.\"}",null));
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
