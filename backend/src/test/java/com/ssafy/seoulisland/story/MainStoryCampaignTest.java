package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

class MainStoryCampaignTest {
    @Test
    void actsRunInOrderAndEachNeedsThePreviousOne() {
        assertThat(MainStoryCampaign.ACTS).extracting(MainStoryCampaign.Act::code)
                .containsExactly("PROLOGUE", "ACT1", "ACT2", "ACT3", "ACT4", "ACT5", "FINALE");
        for (int i = 0; i < MainStoryCampaign.ACTS.size(); i++) {
            String expected = i == 0 ? null : MainStoryCampaign.ACTS.get(i - 1).code();
            assertThat(MainStoryCampaign.ACTS.get(i).prerequisite()).isEqualTo(expected);
        }
    }

    @Test
    void chaptersMapOntoActsAndCompletedStoriesFollowTheCampaign() {
        assertThat(List.of(1, 2, 3, 4, 5, 6)).extracting(c -> MainStoryCampaign.actOf(c, "ACTIVE", null))
                .containsExactly("PROLOGUE", "ACT1", "ACT2", "ACT2", "ACT3", "ACT3");
        assertThat(MainStoryCampaign.actOf(3, "PAUSED", null)).isEqualTo("ACT2");
        assertThat(MainStoryCampaign.actOf(6, "COMPLETED", null)).isEqualTo("ACT3");
        assertThat(MainStoryCampaign.actOf(6, "COMPLETED", "ACT4")).isEqualTo("ACT4");
    }

    @Test
    void requiredStepsCarryAServerEvidenceAndSkipRemovedAiOrDrawingSteps() {
        var steps = MainStoryCampaign.ACTS.stream().flatMap(a -> a.steps().stream()).toList();
        assertThat(steps).allSatisfy(step -> assertThat(step.evidence()).isNotBlank());
        assertThat(steps).extracting(MainStoryCampaign.Step::code).doesNotContain(
                "TALK_WITH_AI_NPC", "AI_3D_TRANSFORM", "USE_CREATION", "FIRST_DOODLE", "CREATE_FIRST_VEHICLE", "EQUIP_FIRST_VEHICLE");
        assertThat(MainStoryCampaign.statusOf("ACT2", "ACT3")).isEqualTo("COMPLETED");
        assertThat(MainStoryCampaign.statusOf("ACT3", "ACT3")).isEqualTo("ACTIVE");
        assertThat(MainStoryCampaign.statusOf("FINALE", "FREE_PLAY")).isEqualTo("COMPLETED");
    }
}
