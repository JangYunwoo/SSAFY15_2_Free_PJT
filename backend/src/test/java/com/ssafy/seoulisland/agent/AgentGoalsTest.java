package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.mvp.ApiProblem;

/** 목표 판정 (DB 없이): 진행률 · 막 순서 · 포기 조건 · 판정할 수 없는 조건 거절 */
class AgentGoalsTest {

    @Test
    @DisplayName("진행률은 조건별 진척의 최솟값, 모든 조건이 맞아야 1")
    void 진행률() {
        Map<String, Object> facts = Map.of("coins", 5000L, "homes", 0L, "loans", 1L, "act", "ACT2");
        assertThat(AgentGoals.progress(Map.of("coinsAtLeast", 10000), facts)).isEqualTo(0.5);
        assertThat(AgentGoals.progress(Map.of("coinsAtLeast", 4000, "homesAtLeast", 1), facts)).isZero();
        assertThat(AgentGoals.progress(Map.of("loansAtMost", 1), facts)).isEqualTo(1.0);
        assertThat(AgentGoals.progress(Map.of("storyActAtLeast", "ACT4"), facts)).isEqualTo(0.5);
        assertThat(AgentGoals.progress(Map.of(), facts)).as("조건 없는 목표는 스스로 끝나지 않는다").isZero();
    }

    @Test
    @DisplayName("막 순서: 막 정보가 없으면 프롤로그로 본다")
    void 막() {
        assertThat(AgentGoals.actRatio(null, "ACT1")).isZero();
        assertThat(AgentGoals.actRatio("FINALE", "FINALE")).isEqualTo(1.0);
        assertThat(AgentGoals.actRatio("ACT3", "PROLOGUE")).isEqualTo(1.0);
    }

    @Test
    @DisplayName("포기 조건: 실패 횟수 · 마감")
    void 포기() {
        Instant now = Instant.parse("2026-11-07T00:00:00Z");
        assertThat(AgentGoals.abandoned(Map.of("failuresAtLeast", 5), 5, now)).isTrue();
        assertThat(AgentGoals.abandoned(Map.of("failuresAtLeast", 5), 4, now)).isFalse();
        assertThat(AgentGoals.abandoned(Map.of("deadlineAt", "2026-11-06T23:59:00Z"), 0, now)).isTrue();
        assertThat(AgentGoals.abandoned(Map.of("deadlineAt", "bad"), 0, now)).isFalse();
    }

    @Test
    @DisplayName("서버가 원장으로 판정할 수 없는 조건 · 추론 원문은 거절")
    void 검사() {
        assertThatThrownBy(() -> AgentGoals.validate(new AgentGoals.GoalSpec("long.x", null, "long", "own_home", "집",
                Map.of(), Map.of("feelsHappy", true), Map.of(), 50))).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> AgentGoals.validate(new AgentGoals.GoalSpec("long.x", null, "long", "own_home", "집",
                Map.of("reasoning", "..."), Map.of("homesAtLeast", 1), Map.of(), 50))).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> AgentGoals.validate(new AgentGoals.GoalSpec("long.x", null, "huge", "own_home", "집",
                Map.of(), Map.of(), Map.of(), 50))).isInstanceOf(ApiProblem.class);
        AgentGoals.validate(new AgentGoals.GoalSpec("long.x", null, "long", "own_home", "집", Map.of(), Map.of("homesAtLeast", 1),
                Map.of("failuresAtLeast", 5), 90));
    }
}
