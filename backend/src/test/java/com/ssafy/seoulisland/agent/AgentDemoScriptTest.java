package com.ssafy.seoulisland.agent;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;

/** 발표 시연 대본 (shared/agent-demo-script.json): 나현이 현민의 정해진 말에 정해진 답 · 행동만 한다. */
class AgentDemoScriptTest {
    private static String id(String text){var line=AgentDemoScript.match("나현",AgentNames.strip(text,"나현"));return line==null?null:line.id();}

    @Test void nahyunFollowsTheWholePresentationScriptInOrder(){
        assertThat(id("야 나현 뭐해?")).isEqualTo("doing");
        assertThat(AgentDemoScript.match("나현","뭐해?").reply()).isEqualTo("나 낚시 중");
        assertThat(id("같이하자")).isEqualTo("join");
        assertThat(AgentDemoScript.match("나현","같이 하자!").action()).isEqualTo("follow");
        assertThat(AgentDemoScript.match("나현","같이 하자!").activity()).isEqualTo("fishing");
        assertThat(id("야 같이 차타고 주현이집 놀러가자")).isEqualTo("ride");
        assertThat(AgentDemoScript.match("나현","같이 차 타고 주현이 집 가자").action()).isEqualTo("ride");
        assertThat(id("내 물고기 자랑할게")).isEqualTo("brag");
        assertThat(AgentDemoScript.match("나현","내 물고기 자랑할게").reply()).isEqualTo("오 ㅋㅋ 기엽드");
        assertThat(id("우리 윤우도 불러서 넷이 63빌딩 게임 ㄱㄱ ?")).isEqualTo("stairs");
        assertThat(AgentDemoScript.match("나현","63빌딩 ㄱㄱ").activity()).isEqualTo("game");
        assertThat(id("나 이제 혼자 농장섬가서 농사좀 할게 다들 잘가")).isEqualTo("bye");
        assertThat(AgentDemoScript.match("나현","다들 잘가").action()).isEqualTo("farewell");
        assertThat(AgentDemoScript.match("나현","다들 잘가").reply()).isEqualTo("그래 잘가 ㅃㅇㅃㅇ");
    }
    @Test void onlyTheScriptedResidentAndOnlyScriptedWords(){
        assertThat(AgentDemoScript.match("신예지","뭐해?")).isNull();
        assertThat(AgentDemoScript.match("나현","오늘 날씨 어때?")).isNull();
        assertThat(AgentDemoScript.match("나현","")).isNull();
        assertThat(AgentDemoScript.match(null,"뭐해")).isNull();
        assertThat(AgentDemoScript.names()).contains("나현");
    }
    @Test void aLeadingYaStillCallsTheName(){
        assertThat(AgentNames.addressed("야 나현 뭐해?","나현")).isTrue();
        assertThat(AgentNames.addressed("나현아 뭐해?","나현")).isTrue();
        assertThat(AgentNames.addressed("저기 나현아","나현")).isTrue();
        assertThat(AgentNames.strip("야 나현 뭐해?","나현")).isEqualTo("뭐해?");
        assertThat(AgentNames.addressed("야 같이 하자","나현")).isFalse();
        assertThat(AgentNames.addressed("야나현","나현")).isFalse();
        assertThat(AgentNames.otherCall("야 나현 뭐해?","나현")).isFalse();
    }
}
