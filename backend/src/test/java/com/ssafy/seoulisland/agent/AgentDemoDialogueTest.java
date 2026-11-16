package com.ssafy.seoulisland.agent;

import java.util.*;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;

class AgentDemoDialogueTest {
    final AgentDemoDialogue dialogue=new AgentDemoDialogue(true);
    final UUID agent=UUID.fromString("00000000-0000-0000-0000-000000000001");
    @Test void exactly300DistinctRealFoodChoicesAndAtLeast50StoredRepliesPerFamily(){
        assertThat(dialogue.foods()).hasSize(300).doesNotHaveDuplicates().contains("마라탕","떡볶이","족발","피자","비빔밥","불고기");
        var json=tools.jackson.databind.json.JsonMapper.builder().build();
        try(var stream=getClass().getResourceAsStream("/agent-demo-dialogue.json")){
            var root=json.readTree(stream);
            for(var family:root.path("templates")){
                assertThat(family.path("casual").size()+family.path("polite").size()).isGreaterThanOrEqualTo(50);
                Set<String> seen=new HashSet<>();for(var style:family)for(var line:style)assertThat(seen.add(line.asString())).isTrue();
            }
        }catch(java.io.IOException e){throw new AssertionError(e);}
    }
    @Test void nineCategoriesRecognizeSpacingAndNaturalPhrasingWithoutGenericAcknowledgements(){
        Map<String,String> examples=Map.ofEntries(Map.entry("밥먹었어?","MEAL"),Map.entry("식사하셨어요?","MEAL"),Map.entry("뭐 먹었어?","MEAL"),Map.entry("뭘 먹었어?","MEAL"),Map.entry("뭘 먹는 걸 좋아해?","PREFERENCE"),Map.entry("뭘 먹을까?","MENU"),
                Map.entry("지금 뭐 하고 있어?","DOING"),Map.entry("뭐해?","DOING"),Map.entry("무슨 음식 좋아해?","PREFERENCE"),
                Map.entry("오늘 날씨 어때?","WEATHER"),Map.entry("오늘 날씨 좋은 것 같아요","WEATHER_AGREE"),Map.entry("겨울은 해가 짧아서 싫어","WEATHER_AGREE"),Map.entry("오늘 저녁 뭐먹지?","MENU"),
                Map.entry("같이 축구할래?","INVITE"),Map.entry("같이 낚시하자","INVITE"),Map.entry("카지노 할 사람!","RECRUIT"),Map.entry("낚시할사람","RECRUIT"),
                Map.entry("게임 져서 기분 안 좋아","EMOTION"),Map.entry("오늘 일이 잘돼서 행복해요","EMOTION"));
        examples.forEach((text,category)->{
            assertThat(AgentDemoDialogue.category(text)).as(text).isEqualTo(category);
            String reply=dialogue.reply(agent,text,null,1000).text();assertThat(reply).isNotBlank().doesNotContain("{","무슨 얘기 할까","저도 그렇게 생각해");
        });
    }
    @Test void unknownLanguageAndNegatedInvitationsAreSilent(){
        for(String text:List.of("은혜는 어디로 이사했어?","양자역학 설명해줘","xyz!?","같이 게임하지 마","낚시 안 할래","같이 게임하자고 했어")){
            assertThat(dialogue.reply(agent,text,null,1000).text()).as(text).isEmpty();
        }
    }
    @Test void foodStatusAndPreferenceStayConsistentAcrossConversationsWithinThirtyMinutes(){
        String first=dialogue.reply(agent,"밥먹었어?",null,1000).text();
        for(int i=0;i<20;i++){
            String next=dialogue.reply(agent,"밥 먹었어?",null,2000+i).text();
            assertThat(next.contains("아직")).isEqualTo(first.contains("아직"));
            if(!first.contains("아직"))assertThat(dialogue.foods().stream().filter(first::contains).anyMatch(next::contains)).isTrue();
        }
        String activity=dialogue.reply(agent,"뭐해?",null,3000).text();assertThat(dialogue.reply(agent,"뭐하고있어?",null,4000).text()).isEqualTo(activity);
        assertThat(dialogue.reply(agent,"뭐해?","fishing",5000).text()).contains("낚시");
    }
    @Test void weatherAgreesAndTheFollowingQuestionRetainsThatWeather(){
        assertThat(dialogue.reply(agent,"여긴 비 와",null,1000).text()).contains("비");
        assertThat(dialogue.reply(agent,"날씨 어때?",null,2000).text()).contains("비").doesNotContain("햇살");
        assertThat(dialogue.reply(agent,"게임 져서 기분 안 좋아",null,3000).text()).doesNotContain("축하","기분 좋아");
    }
    @Test void mealAndActivityCrossQuestionsCannotContradictEachOther(){
        UUID id=UUID.fromString("00000000-0000-0000-0000-00000000005a");
        String meal=dialogue.reply(id,"밥먹었어?",null,1000).text();
        assertThat(meal).contains("아직");
        assertThat(dialogue.reply(id,"뭐해?",null,1001).text()).doesNotContain("밥 먹고");
        for(int i=0;i<50;i++)assertThat(dialogue.reply(id,"밥먹었어?",null,1100+i).text()).contains("아직");
    }
    @Test void namesMatchFullAndGivenNamesButNotOrdinaryReferences(){
        for(String name:List.of("신예지","신예지야","예지","예지야","예지님")){
            assertThat(AgentNames.addressed(name+" 밥먹었어?","신예지")).as(name).isTrue();
            assertThat(AgentNames.strip(name+" 밥먹었어?","신예지")).isEqualTo("밥먹었어?");
        }
        assertThat(AgentNames.addressed("예지가 말했다","신예지")).isFalse();
        assertThat(AgentNames.aliases("남궁민수")).contains("민수").doesNotContain("궁민수");
        assertThat(AgentNames.otherCall("은혜야","신예지")).isTrue();
        assertThat(AgentNames.otherCall("진짜야?","신예지")).isFalse();
    }
    @Test void everydayWordsShapedLikeVocativesDoNotEndTheCurrentConversation(){
        for(String text:List.of("괜찮아?","있잖아","있잖아 오늘 비 와","좋잖아","최고야!","대박이야","선생님 밥 먹었어요?","아저씨","오늘날씨 어때?"))
            assertThat(AgentNames.otherCall(text,"신예지")).as(text).isFalse();
        for(String text:List.of("은혜야","은혜야 이리 와","민수야!","지훈아","하늘님","수진씨"))
            assertThat(AgentNames.otherCall(text,"신예지")).as(text).isTrue();
    }
    @Test void nonFoodPreferencesAndCookingQuestionsStaySilent(){
        for(String text:List.of("무슨 게임 좋아해?","어떤 차 좋아해?","무슨 노래 좋아해요?","밥은 어떻게 만들어?","밥은 전자레인지에 돌려?")){
            assertThat(AgentDemoDialogue.category(text)).as(text).isEqualTo("UNKNOWN");
            assertThat(dialogue.reply(agent,text,null,1000).text()).as(text).isEmpty();
        }
        for(String text:List.of("뭐 좋아해?","어떤 맛 좋아해?","뭐 먹는 거 좋아해?"))assertThat(AgentDemoDialogue.category(text)).as(text).isEqualTo("PREFERENCE");
        for(String text:List.of("밥은?","밥은 먹었어?","밥은 드셨어요?"))assertThat(AgentDemoDialogue.category(text)).as(text).isEqualTo("MEAL");
    }
    @Test void feelingsAboutALostGameAreSympathyButBareRefusalsStaySilent(){
        for(String text:List.of("게임 못해서 속상해","오늘 게임 못해서 기분 안 좋아","낚시 하기 싫어 피곤해")){
            assertThat(AgentDemoDialogue.category(text)).as(text).isEqualTo("EMOTION");
            assertThat(dialogue.reply(agent,text,null,1000).text()).as(text).isNotBlank().doesNotContain("축하");
        }
        assertThat(AgentDemoDialogue.category("낚시 안 할래")).isEqualTo("UNKNOWN");
        assertThat(AgentDemoDialogue.category("게임 하기 싫어")).isEqualTo("UNKNOWN");
    }
}
