package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 사회 약속 상태 전이 · 자리 최소 거리 (로드맵 14단계) */
class AgentSocialPlansTest {

    @Test
    @DisplayName("상태는 앞으로만 간다: 끝난 약속은 다시 열리지 않는다")
    void 전이() {
        assertThat(AgentSocialPlans.canMove("PROPOSED", "ACCEPTED")).isTrue();
        assertThat(AgentSocialPlans.canMove("ACCEPTED", "MEETING")).isTrue();
        assertThat(AgentSocialPlans.canMove("MEETING", "ACTIVE")).isTrue();
        assertThat(AgentSocialPlans.canMove("ACTIVE", "DONE")).isTrue();
        assertThat(AgentSocialPlans.canMove("MEETING", "FAILED")).isTrue();
        assertThat(AgentSocialPlans.canMove("PROPOSED", "ACTIVE")).isFalse();
        assertThat(AgentSocialPlans.canMove("ACCEPTED", "PROPOSED")).isFalse();
        for (String closed : List.of("DONE", "DECLINED", "CANCELLED", "FAILED"))
            assertThat(AgentSocialPlans.canMove(closed, "ACTIVE")).isFalse();
    }

    @Test
    @DisplayName("사람 · NPC · 에이전트와 최소 거리 안이면 그 자리는 쓰지 않는다")
    void 최소거리() {
        AgentSocialPlans.Spot s = new AgentSocialPlans.Spot("fish_0_0", "water", 10, 10, null, null, 2.0);
        assertThat(AgentSocialPlans.clear(s, List.of())).isTrue();
        assertThat(AgentSocialPlans.clear(s, List.of(new AgentSocialPlans.Point(11.0, 10.5)))).isFalse();
        assertThat(AgentSocialPlans.clear(s, List.of(new AgentSocialPlans.Point(13.0, 10.0)))).isTrue();
        assertThat(AgentSocialPlans.clear(s, List.of(new AgentSocialPlans.Point(null, 10.0)))).isTrue();
    }
}
