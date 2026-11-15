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
    @Test void myCarWordsInEverydayFormsMeanTheResidentGetsInMyCar(){
        for(String t:List.of("내 차 타","내 차에 타","내 차 타고 가자","내 차에 타 ㅋㅋ","내 차 타!!","얼른 내 차 타","우리 차에 같이 타자","내 차 탈래?","태워 줄게","내가 태워줄게"))
            assertThat(AgentConversationIntent.vehicleRole(t)).as(t).isEqualTo("agent_passenger");
        for(String t:List.of("차 타자 ㅋㅋ","같이 타자","차 타고 가자","드라이브 가자"))assertThat(AgentConversationIntent.vehicleRole(t)).as(t).isEqualTo("unspecified");
        for(String t:List.of("나 좀 태워줘","네 차 타도 돼?","경복궁으로 태워 줄래?","너 차 태워줘"))assertThat(AgentConversationIntent.vehicleRole(t)).as(t).isEqualTo("user_passenger");
        for(String t:List.of("내 차 타지 마","그가 내 차 타라고 했어","어제 내 차 탔어","태워 줘서 고마워","언니 차 예쁘다","기차 타고 왔어","차 있어?","내 차 멋있지"))
            assertThat(AgentConversationIntent.vehicleRole(t)).as(t).isNull();
        for(String t:List.of("내 차에 타","차 타자 ㅋㅋ","내 차 타고 가자"))assertThat(AgentConversationIntent.of(t).intent()).as(t).isEqualTo("VEHICLE");
    }
    @Test void homeWordsWithLaughsAndSmallVariationsAreHomeRequests(){
        for(String t:List.of("우리 집 가자","우리 집으로 가자!","우리 집 가자 ㅋㅋ","우리 집으로 같이 가자","같이 우리 집 가자","집에 가자","우리집 ㄱㄱ","내 집 갈래?"))
            assertThat(AgentInteractionHomes.request(t)).as(t).isTrue();
        for(String t:List.of("우리 집 어디야?","집 좋다","우리 집 가자고 했잖아","집에 가고 싶다"))assertThat(AgentInteractionHomes.request(t)).as(t).isFalse();
    }
    @Test void rideReasonsAreShortAndNeverMentionFriends(){
        for(String code:List.of("VEHICLE_NO_LICENSE","VEHICLE_NONE","VEHICLE_NOT_READY","VEHICLE_FULL","VEHICLE_UNAVAILABLE"))for(boolean ai:List.of(true,false))for(boolean polite:List.of(true,false)){
            String line=AgentInteractionVehicles.reason(code,ai,polite);
            assertThat(line).as(code).isNotBlank().doesNotContain("친구");assertThat(line.length()).as(code).isLessThan(40);
        }
        assertThat(AgentInteractionVehicles.reason("VEHICLE_NONE",false,false)).isEqualTo("차가 아직 없네.");
        assertThat(AgentInteractionVehicles.reason("VEHICLE_NO_LICENSE",false,false)).isEqualTo("면허가 있어야 운전할 수 있어.");
        assertThat(AgentInteractionVehicles.reason("VEHICLE_FULL",false,false)).isEqualTo("자리가 꽉 찼어.");
    }
}
