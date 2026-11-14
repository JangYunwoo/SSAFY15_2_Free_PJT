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
    @Test void everydayFollowWordsAndCallsAreRequestsButQuotesAndExclamationsAreNot(){
        for(String text:List.of("같이 가자","우리 같이 가자","나랑 가자","같이 ㄱㄱ","가자","따라와","따라와 봐","함께 가자","같이 가요~"))assertThat(AgentConversationIntent.explicitFollow(text)).as(text).isTrue();
        for(String text:List.of("누가 같이 가자고 했어","가자고 했잖아","같이 가지 말자","가자미 먹었어"))assertThat(AgentConversationIntent.explicitFollow(text)).as(text).isFalse();
        for(String text:List.of("이리 와","일로와봐","일로 와봐!","여기로 와","빨리 와","어디야 와","얼른 와요","와봐"))assertThat(AgentConversationIntent.call(text)).as(text).isTrue();
        for(String text:List.of("와","와!","와 대박","비가 와","친구가 와","내일 와?"))assertThat(AgentConversationIntent.call(text)).as(text).isFalse();
    }
    @Test void stoppingTheFollowIsAGoodbye(){
        for(String text:List.of("헤어지자","그만 따라와","그만 따라오라고","따라오지 마","동행 취소","이제 가 봐","같이 가지 말자","이제 그만 따라와"))
            assertThat(AgentConversationIntent.farewell(text,List.of())).as(text).isTrue();
        for(String text:List.of("같이 가자","따라와","그만","됐어","취소","동행할래?"))assertThat(AgentConversationIntent.farewell(text,List.of("상대: a","나: b"))).as(text).isFalse();
    }
    @Test void explicitVehicleRolesDestinationsAndAlightingAreNotQuotedOrNegatedCommands(){
        for(String t:List.of("나 좀 태워줘","태워줄게","내 차 타","같이 타자","내가 탈게","타도 돼?","경복궁으로 태워줘"))assertThat(AgentConversationIntent.explicitVehicle(t)).as(t).isTrue();
        for(String t:List.of("그가 내 차 타라고 했어","같이 타지 마","내 차 타지 마","태워주지 마","내가 탈게라는 뜻이야?"))assertThat(AgentConversationIntent.explicitVehicle(t)).as(t).isFalse();
        assertThat(AgentConversationIntent.vehicleRoleAnswer("네가 운전해")).isEqualTo("user_passenger");
        assertThat(AgentConversationIntent.vehicleRoleAnswer("내가 운전할게")).isEqualTo("agent_passenger");
        assertThat(AgentConversationIntent.vehicleRoleAnswer("아니 네가 운전하지 마")).isNull();
        assertThat(AgentConversationIntent.vehicleDestination("경복궁으로 나 좀 태워줘")).isEqualTo("경복궁");
        assertThat(AgentConversationIntent.physicalCancel("내려줘")).isTrue();
        assertThat(AgentConversationIntent.physicalCancel("내리지 마")).isFalse();
        for(String t:List.of("태워줄래?","태워 줄래?","경복궁까지 태워줄래?","경복궁으로 나 좀 태워줘"))assertThat(AgentConversationIntent.of(t).role()).as(t).isEqualTo("user_passenger");
        for(String t:List.of("태워줄게","태워 줄게","내 차 타"))assertThat(AgentConversationIntent.of(t).role()).as(t).isEqualTo("agent_passenger");
    }
}
