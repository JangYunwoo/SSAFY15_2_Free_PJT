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
            when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply(json.writeValueAsString(java.util.Map.of("intent","CHAT","reply","가".repeat(length-1)+"요")),null));
            var result=model.answer("안녕","",List.of(),true);
            if(length==120)assertThat(result.reply()).hasSize(120);else assertThat(result.code()).isEqualTo("INVALID_OUTPUT");
        }
    }
    @Test void structuredReplyAndUnsupportedActionsAreSeparated() {
        var brain=mock(NpcThinkBridge.class);var model=new AgentConversationModel(brain,JsonMapper.builder().build());
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"그렇게 볼 수도 있겠네요.\"}",null));
        assertThat(model.answer("어떻게 생각해?","차분함",List.of(),true).reply()).isEqualTo("그렇게 볼 수도 있겠네요.");
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply("{\"intent\":\"FOLLOW\",\"reply\":\"그건 잘 모르겠어.\"}",null));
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
    @Test void speechLevelStaysWithTheRelationshipAndOneRetryFixesADrift() {
        var brain=mock(NpcThinkBridge.class);var model=new AgentConversationModel(brain,JsonMapper.builder().build());
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(
                new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"아까 김밥 먹었어요.\"}",null),
                new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"아까 김밥 먹었어 ㅎㅎ\"}",null));
        assertThat(model.answer("뭐 먹었어?","",List.of(),false).reply()).isEqualTo("아까 김밥 먹었어 ㅎㅎ");
        verify(brain,times(2)).converse(anyList(),anyMap(),any());
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"응 좋아. 너는요?\"}",null));
        assertThat(model.answer("기분 어때?","",List.of(),false).code()).isEqualTo("INVALID_OUTPUT");
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"날이 좋아서 기분 괜찮아요.\"}",null));
        assertThat(model.answer("기분 어때요?","",List.of(),true).reply()).isEqualTo("날이 좋아서 기분 괜찮아요.");
    }
    @Test void inventedCountsAreRetriedOnceThenRefused() {
        var brain=mock(NpcThinkBridge.class);var model=new AgentConversationModel(brain,JsonMapper.builder().build());
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(
                new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"아, 잡았어 5마리 정도야.\"}",null),
                new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"글쎄, 잘 모르겠어.\"}",null));
        assertThat(model.answer("오늘 어땠어?","",List.of(),false).reply()).isEqualTo("글쎄, 잘 모르겠어.");
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"코인 300코인 있어.\"}",null));
        assertThat(model.answer("오늘 어땠어?","",List.of(),false).code()).isEqualTo("INVALID_OUTPUT");
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"두 시간 정도 산책했어.\"}",null));
        assertThat(model.answer("오늘 뭐 했어?","",List.of(),false).reply()).isEqualTo("두 시간 정도 산책했어.");
    }
    @Test void mixedScriptRepliesAreRetried() {
        var brain=mock(NpcThinkBridge.class);var model=new AgentConversationModel(brain,JsonMapper.builder().build());
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(
                new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"고구마 산楂으로 끝냈어. 달icious해.\"}",null),
                new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"고구마 먹었어. 달달했어.\"}",null));
        assertThat(model.answer("뭐 먹었어?","",List.of(),false).reply()).isEqualTo("고구마 먹었어. 달달했어.");
        assertThat(AgentConversationModel.followUp("왜?",List.of("상대: 오늘 어때?","나: 오늘은 좀 피곤해."))).contains("오늘은 좀 피곤해.","이유");
        assertThat(AgentConversationModel.followUp("왜?",List.of())).isNull();
        assertThat(AgentConversationModel.followUp("왜 그렇게 생각해?",List.of("나: 좋아."))).isNull();
    }
    @Test void recentLinesTellTheModelWhoSaidWhat() {
        var brain=mock(NpcThinkBridge.class);var model=new AgentConversationModel(brain,JsonMapper.builder().build());
        when(brain.converse(anyList(),anyMap(),any())).thenReturn(new NpcThinkBridge.PlanReply("{\"intent\":\"CHAT\",\"reply\":\"어제 늦게 잤거든.\"}",null));
        model.answer("왜?","",List.of("상대: 오늘 어때?","나: 오늘은 좀 피곤해."),false);
        var sent=org.mockito.ArgumentCaptor.forClass(List.class);verify(brain).converse(sent.capture(),anyMap(),any());
        String user=((String[])sent.getValue().get(1))[1];
        assertThat(user).contains("상대가 말함: 오늘 어때?","네가 말함: 오늘은 좀 피곤해.");
    }
    @Test void toneCheckSeparatesCasualAndPoliteEndings() {
        for(String casual:List.of("아까 김밥 먹었어 ㅎㅎ","빗소리 들으면 마음이 편해져서.","필요 없어. 괜찮아!","응!"))assertThat(AgentConversationModel.toneMatches(casual,false)).as(casual).isTrue();
        for(String polite:List.of("아까 김밥 먹었어요.","그건 잘 모르겠어요.","좋아. 고마워요"))assertThat(AgentConversationModel.toneMatches(polite,false)).as(polite).isFalse();
        for(String polite:List.of("아까 김밥 먹었어요 ㅎㅎ","아! 좋네요.","감사합니다."))assertThat(AgentConversationModel.toneMatches(polite,true)).as(polite).isTrue();
        for(String casual:List.of("아까 김밥 먹었어.","좋아요. 근데 왜 물어봐?"))assertThat(AgentConversationModel.toneMatches(casual,true)).as(casual).isFalse();
    }
    @Test void promptAllowsSmallTalkButNeverRecordedFacts() {
        for(boolean polite:List.of(true,false)){
            String system=AgentConversationModel.system(polite);
            assertThat(system).contains("밥","날씨","기분","지어내서 답해도 된다","코인","집","물고기","친구","위치","절대 지어내지 않고","'왜?'");
            assertThat(system).contains(polite?"존댓말만":"반말만");
        }
    }
}
