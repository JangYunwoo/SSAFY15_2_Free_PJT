package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.mvp.ApiProblem;

/** 제한된 경험 학습 (DB 없이): 허용 이름공간 · 금지 낱말 · 이동 평균 폭 · 값 범위 */
class AgentLearningTest {

    @Test
    @DisplayName("허용된 이름공간만 받고, 한도 · 경제 · 권한 · 프롬프트 · 코드 낱말이 들어간 키는 거절")
    void 키() {
        assertThat(AgentLearning.namespace("success.fishing")).isEqualTo("success");
        assertThat(AgentLearning.namespace("strategy.minigame.karaoke")).isEqualTo("strategy");
        for (String bad : new String[] { "success.daily_cap", "income.economy_rule", "strategy.admin_role", "interest.system_prompt",
                "cost.self_code", "safety.limit", "auth.password" }) {
            assertThatThrownBy(() -> AgentLearning.namespace(bad)).as(bad).isInstanceOf(ApiProblem.class);
        }
        assertThatThrownBy(() -> AgentLearning.namespace("mood.happy")).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> AgentLearning.namespace("success.Fishing")).isInstanceOf(ApiProblem.class);
    }

    @Test
    @DisplayName("이동 평균: 학습률은 0.05~0.3 으로 잘리고, 값은 이름공간 범위를 넘지 않는다")
    void 이동평균() {
        double[] unit = { 0, 1 };
        assertThat(AgentLearning.step(0.5, 1, 0.2, unit)).isEqualTo(0.6);
        assertThat(AgentLearning.step(0.5, 1, 5.0, unit)).as("학습률 상한 0.3").isEqualTo(0.65);
        assertThat(AgentLearning.step(0.5, 1, 0.0, unit)).as("학습률 하한 0.05").isEqualTo(0.525);
        assertThat(AgentLearning.step(0.9, 100, 0.3, unit)).as("관찰값도 범위로 자름").isEqualTo(0.93);
    }
}
