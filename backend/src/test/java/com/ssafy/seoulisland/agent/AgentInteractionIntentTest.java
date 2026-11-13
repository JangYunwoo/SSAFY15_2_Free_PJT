package com.ssafy.seoulisland.agent;
import static org.assertj.core.api.Assertions.*;
import java.util.List;
import org.junit.jupiter.api.Test;
class AgentInteractionIntentTest {
    @Test void explicitCompanionshipIsDistinctFromQuotationNegationAndOtherCancellation(){
        for(String text:List.of("같이 갈래?","같이 가자","같이 ㄱ?","너도 올래?","따라와","나랑 같이 가자","따라와줘요"))assertThat(AgentConversationIntent.explicitFollow(text)).as(text).isTrue();
        for(String text:List.of("누가 같이 가자고 했어","따라와라는 뜻이야?","같이 가지 말자","내 이름은 다영이야"))assertThat(AgentConversationIntent.explicitFollow(text)).as(text).isFalse();
        for(String text:List.of("그만하자","동행 취소","따라오지 마","아니, 가지 마","헤어지자","나중에 봐"))assertThat(AgentConversationIntent.physicalCancel(text)).as(text).isTrue();
        for(String text:List.of("내 기억 삭제하지 마","거짓말하지 마","차 타지 마","아니 그만두지 마"))assertThat(AgentConversationIntent.physicalCancel(text)).as(text).isFalse();
    }
}
