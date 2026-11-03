package com.ssafy.seoulisland.learning;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.mvp.ApiProblem;

class LearningRulesTest {
    @Test void durations_and_rewards_are_fixed() {
        assertThat(LearningRules.reward(30)).isEqualTo(20);
        assertThat(LearningRules.reward(120)).isEqualTo(60);
        assertThat(LearningRules.reward(240)).isEqualTo(100);
        assertThat(LearningRules.reward(480)).isEqualTo(160);
        assertThatThrownBy(() -> LearningRules.reward(60)).isInstanceOf(ApiProblem.class);
    }

    @Test void titles_change_at_exact_thresholds() {
        assertThat(LearningRules.title(0)).isEqualTo("교육생");
        assertThat(LearningRules.title(200)).isEqualTo("프로젝트 입문자");
        assertThat(LearningRules.title(500)).isEqualTo("주니어 개발자");
        assertThat(LearningRules.title(1000)).isEqualTo("시니어 개발자");
        assertThat(LearningRules.title(2000)).isEqualTo("동글서울 테크 리더");
        assertThat(LearningRules.nextTitle(499)).containsEntry("title", "주니어 개발자")
                .containsEntry("requiredXp", 500).containsEntry("remainingXp", 1);
        assertThat(LearningRules.nextTitle(2000)).isEmpty();
    }

    @Test void daily_period_resets_at_five_in_korea() {
        assertThat(LearningRules.periodStart(Instant.parse("2026-10-26T19:59:59Z")))
                .isEqualTo(Instant.parse("2026-10-25T20:00:00Z"));
        assertThat(LearningRules.periodStart(Instant.parse("2026-10-26T20:00:00Z")))
                .isEqualTo(Instant.parse("2026-10-26T20:00:00Z"));
    }
}
