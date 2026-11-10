package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.agent.AgentLicenses.Attempt;

/** 운전면허 단계 (작업지시 4번): 합격 > 시험 중(첫 시도) · 재도전 > 불합격 > 교육(시험장으로 가는 중) > 아직 */
class AgentLicensesTest {

    static Attempt a(String status, String reason) {
        return new Attempt(status, Instant.EPOCH, reason);
    }

    @Test
    @DisplayName("원장으로 단계를 정한다")
    void 단계() {
        assertThat(AgentLicenses.stage(true, List.of(a("REJECTED", "away")), false)).isEqualTo("DONE");
        assertThat(AgentLicenses.stage(false, List.of(a("OPEN", null)), false)).isEqualTo("TESTING");
        assertThat(AgentLicenses.stage(false, List.of(a("OPEN", null), a("REJECTED", "too_fast")), false)).isEqualTo("RETRY");
        assertThat(AgentLicenses.stage(false, List.of(a("REJECTED", "expired")), true)).isEqualTo("FAILED");
        assertThat(AgentLicenses.stage(false, List.of(), true)).isEqualTo("TRAINING");
        assertThat(AgentLicenses.stage(false, List.of(), false)).isEqualTo("NONE");
        assertThat(AgentLicenses.order("TESTING")).isLessThan(AgentLicenses.order("FAILED"));
        assertThat(AgentLicenses.order("FAILED")).isLessThan(AgentLicenses.order("DONE"));
    }
}
