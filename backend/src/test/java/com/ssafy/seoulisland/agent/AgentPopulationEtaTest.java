package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 관리자 집/차 화면 예상 일수 — 벌이 없는 에이전트 하나 때문에 화면 전체가 500 이던 결함의 회귀 시험 */
class AgentPopulationEtaTest {

    @Test
    @DisplayName("목표 없음 → null · 이미 모음 → 0 · 벌이 없음 → null (NPE 아님) · 벌이 있음 → 올림한 일수")
    void 예상_일수() {
        assertThat(AgentPopulationController.etaDays(null, 0, 0)).isNull();
        assertThat(AgentPopulationController.etaDays(1000L, 1000, 0)).isZero();
        assertThat(AgentPopulationController.etaDays(1000L, 10, 0)).isNull();
        assertThat(AgentPopulationController.etaDays(1000L, 10, -5)).isNull();
        assertThat(AgentPopulationController.etaDays(1000L, 300, 700)).isEqualTo(7L); // 하루 100냥 · 700 남음
        assertThat(AgentPopulationController.etaDays(1000L, 301, 700)).isEqualTo(7L);
        assertThat(AgentPopulationController.etaDays(1000L, 299, 700)).isEqualTo(8L);
    }
}
