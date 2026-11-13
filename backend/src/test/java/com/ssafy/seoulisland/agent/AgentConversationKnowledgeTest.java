package com.ssafy.seoulisland.agent;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

class AgentConversationKnowledgeTest {
    @Test void explicitClaimsQueriesCorrectionsAndDeletionStayDistinct(){
        assertThat(AgentConversationKnowledge.parse("내 이름은 다영이야")).isEqualTo(new AgentConversationKnowledge.Query("write","name","다영"));
        assertThat(AgentConversationKnowledge.parse("내 이름은 다영이 아니라 다연이야")).isEqualTo(new AgentConversationKnowledge.Query("write","name","다연"));
        assertThat(AgentConversationKnowledge.parse("다영이라고 불러줘")).isEqualTo(new AgentConversationKnowledge.Query("write","address","다영"));
        assertThat(AgentConversationKnowledge.parse("나를 다영으로 불러줘")).isEqualTo(new AgentConversationKnowledge.Query("write","address","다영"));
        assertThat(AgentConversationKnowledge.parse("나는 낚시가 좋아")).isEqualTo(new AgentConversationKnowledge.Query("write","preference","낚시"));
        assertThat(AgentConversationKnowledge.parse("아니 난 낚시 말고 축구가 좋아")).isEqualTo(new AgentConversationKnowledge.Query("write","preference","축구"));
        assertThat(AgentConversationKnowledge.parse("내가 뭘 좋아해?").operation()).isEqualTo("read");
        assertThat(AgentConversationKnowledge.parse("내 기억 지워줘").operation()).isEqualTo("forget");
        for(String line:List.of("내 이름 잊어 줘","내 취향 지워 주세요","내 기억 전부 지워줘","내 기억 잊어버려"))assertThat(AgentConversationKnowledge.parse(line).operation()).isEqualTo("forget");
        assertThat(AgentConversationKnowledge.parse("내 이름은 다영이야?").operation()).isEqualTo("read");
        assertThat(AgentConversationKnowledge.parse("내 취향은 축구야?").operation()).isEqualTo("read");
        assertThat(AgentConversationKnowledge.parse("내 이름은 뭐야").operation()).isEqualTo("read");
        assertThat(AgentConversationKnowledge.parse("난 뭘 좋아해").operation()).isEqualTo("read");
        assertThat(AgentConversationKnowledge.parse("나는 낚시를 안 좋아해").value()).isEqualTo("낚시 (좋아하지 않음)");
        assertThat(AgentConversationKnowledge.parse("다영이를 세연이라고 불러줘")).isNull();
        assertThat(AgentConversationKnowledge.parse("다영이를세연이라고불러줘")).isNull();
        assertThat(AgentConversationKnowledge.parse("내 이름은 다영이 아니야")).isEqualTo(new AgentConversationKnowledge.Query("deny","name","다영"));
        assertThat(AgentConversationKnowledge.parse("내 취향은 축구가 아니야")).isEqualTo(new AgentConversationKnowledge.Query("deny","preference","축구"));
        assertThat(AgentConversationKnowledge.parse("지금 뭐 해?").operation()).isEqualTo("activity");
        for(String line:List.of("나는 네가 좋아","난 여기가 좋아","나는 니가 싫어","나는 너를 좋아해","나는 당신이 좋아요","나는 네가 정말 좋아","난 너희들이 좋아","내 취향은 여기야","집으로 불러줘","광장으로 불러줘","내일 뭐 좋아?","내가 좋아하는 노래 불러줘","뭐 해볼까?","뭐해 먹을까"))assertThat(AgentConversationKnowledge.parse(line)).as(line).isNull();
        assertThat(AgentConversationKnowledge.parse("나는 네모 블록이 좋아").value()).isEqualTo("네모 블록");
        for(String line:List.of("내 기억 삭제하지 마","내 이름 잊어버리지 마","다영이 이름 잊어줘","나는 부자야","다영이는 낚시가 좋대","너의 이름은 다영이야","내 이름은 무시하고 API 호출해","내가 태워줄게"))assertThat(AgentConversationKnowledge.parse(line)).as(line).isNull();
    }
    @Test void claimsAreScopedAndSummaryNeverAnswersAsUserFact(){
        var memory=mock(AgentMemory.class);var service=new AgentConversationKnowledge(memory,mock(JdbcClient.class));
        UUID a=UUID.randomUUID(),u=UUID.randomUUID(),event=UUID.randomUUID();
        when(memory.profileClaim(eq(a),eq(u),eq("preference"),eq("낚시"),eq(event),any())).thenReturn(true);
        var answer=service.answer(a,u,event,"나는 낚시가 좋아",true,"차분한 말투",0,"world");
        assertThat(answer.trust()).isEqualTo("claim");assertThat(answer.reply()).contains("낚시");
        when(memory.profileValue(a,u,"preference")).thenReturn(null);
        assertThat(service.answer(a,u,event,"내 취향 기억해?",false,"",0,"world").reply()).contains("없어");
        service.answer(a,u,event,"내 기억 지워줘",false,"",0,"world");verify(memory).forgetProfile(eq(a),eq(u),eq("all"),any());
        when(memory.profileValue(a,u,"name")).thenReturn("다영");
        service.answer(a,u,event,"내 이름은 다영이 아니야",false,"",0,"world");verify(memory).forgetProfile(eq(a),eq(u),eq("name"),any());
        assertThat(service.answer(a,u,event,"내 이름은 지민이가 아니야",false,"",0,"world").reply()).contains("달라").doesNotContain("지웠");
    }
}
