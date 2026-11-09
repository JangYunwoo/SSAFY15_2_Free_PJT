package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** 막별 신규 진입 스위치와 예전 스위치(5막 · 피날레)를 한 곳에서 합쳐 판정한다. */
class StoryActGatesTest {
    private static FinaleProperties finale(boolean act5, boolean enabled) {
        return new FinaleProperties(act5, enabled, java.util.List.of(), 50, 14, 5_000);
    }

    @Test
    void defaultsAllowEveryAct() {
        StoryActGates gates = new StoryActGates(StoryActFlags.ALL_ON, finale(true, true));
        for (MainStoryCampaign.Act act : MainStoryCampaign.ACTS) assertThat(gates.allowsEntry(act.code())).as(act.code()).isTrue();
        assertThat(gates.finaleCompletionEnabled()).isTrue();
        assertThat(gates.allowsEntry("ACT4")).isFalse();
        assertThat(gates.describe()).containsKeys("PROLOGUE", "ACT1", "ACT5", "FINALE", "FINALE_COMPLETION").doesNotContainKeys("ACT4", "BUSINESS_REGISTRATION");
    }

    @Test
    void eachActFlagStopsOnlyItsEntryAndLegacyFlagsStillApply() {
        StoryActGates act5Off = new StoryActGates(new StoryActFlags(true, true, true, true, false, true), finale(true, true));
        assertThat(act5Off.allowsEntry("ACT5")).isFalse();
        assertThat(act5Off.allowsEntry("ACT3")).isTrue();

        StoryActGates legacyAct5Off = new StoryActGates(StoryActFlags.ALL_ON, finale(false, true));
        assertThat(legacyAct5Off.allowsEntry("ACT5")).isFalse();
        StoryActGates finaleOff = new StoryActGates(new StoryActFlags(true, true, true, true, true, false), finale(true, true));
        assertThat(finaleOff.allowsEntry("FINALE")).isFalse();
        assertThat(finaleOff.finaleCompletionEnabled()).isFalse();
        assertThat(new StoryActGates(StoryActFlags.ALL_ON, finale(true, false)).finaleCompletionEnabled()).isFalse();
        assertThat(act5Off.allowsEntry("FREE_PLAY")).isTrue();
    }
}
