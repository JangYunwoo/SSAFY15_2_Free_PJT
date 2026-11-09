package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.story.MainStoryCampaign;

/** 스토리 실행 계약 (DB 없이): 막 · 단계 순서가 MainStoryCampaign 과 같고, 목표 종류마다 허용 행동이 정해져 있다 */
class AgentStoryPlanTest {

    @Test
    @DisplayName("에이전트 목표는 MainStoryCampaign 의 모든 막 · 단계를 같은 순서로 덮는다 (피날레 영상 단계 제외)")
    void 단계순서() {
        List<String> campaign = MainStoryCampaign.ACTS.stream()
                .flatMap(a -> a.steps().stream().map(s -> a.code() + ":" + s.code()))
                .filter(s -> !s.equals("FINALE:ENDING_VIDEO") && !s.equals("ACT5:PASSPORT"))
                .toList();
        List<String> objectives = AgentStoryPlan.OBJECTIVES.stream().map(o -> o.act() + ":" + o.code()).toList();
        assertThat(objectives).containsExactlyElementsOf(campaign);
        assertThat(AgentStoryPlan.ACTIONS).doesNotContainKey("BUSINESS");
    }

    @Test
    @DisplayName("모든 목표 종류에 허용 행동 목록이 있고, 실행기가 못 하는 종류는 허용 행동이 없다")
    void 허용행동() {
        for (AgentStoryPlan.Objective o : AgentStoryPlan.OBJECTIVES) {
            assertThat(AgentStoryPlan.ACTIONS).as(o.code()).containsKey(o.kind());
            if (AgentStoryPlan.UNSUPPORTED.contains(o.kind())) assertThat(AgentStoryPlan.ACTIONS.get(o.kind())).as(o.code()).isEmpty();
        }
        assertThat(AgentStoryPlan.ACTIONS.get("NPC_CHAT")).contains("NPC_HOLD", "NPC_CHAT");
        assertThat(AgentStoryPlan.ACTIONS.values().stream().flatMap(List::stream)).doesNotContain("COMPLETE", "SKIP");
    }
}
