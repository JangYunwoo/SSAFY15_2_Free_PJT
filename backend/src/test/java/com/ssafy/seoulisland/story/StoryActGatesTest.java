package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** 막별 신규 진입 스위치와 예전 스위치(5막 · 피날레 · 사업)를 한 곳에서 합쳐 판정한다. */
class StoryActGatesTest {
    private static FinaleProperties finale(boolean act5, boolean enabled) {
        return new FinaleProperties(act5, enabled, java.util.List.of(), 50, 14, 5_000);
    }

    @Test
    void defaultsAllowEveryAct() {
        StoryActGates gates = new StoryActGates(StoryActFlags.ALL_ON, finale(true, true), true);
        for (MainStoryCampaign.Act act : MainStoryCampaign.ACTS) assertThat(gates.allowsEntry(act.code())).as(act.code()).isTrue();
        assertThat(gates.finaleCompletionEnabled()).isTrue();
        assertThat(gates.businessRegistrationEnabled()).isTrue();
        assertThat(gates.describe()).containsKeys("PROLOGUE", "ACT1", "ACT5", "FINALE", "FINALE_COMPLETION", "BUSINESS_REGISTRATION");
    }

    @Test
    void eachActFlagStopsOnlyItsEntryAndLegacyFlagsStillApply() {
        StoryActGates act4Off = new StoryActGates(new StoryActFlags(true, true, true, true, false, true, true), finale(true, true), true);
        assertThat(act4Off.allowsEntry("ACT4")).isFalse();
        assertThat(act4Off.allowsEntry("ACT3")).isTrue();
        assertThat(act4Off.businessRegistrationEnabled()).isFalse();

        StoryActGates legacyAct5Off = new StoryActGates(StoryActFlags.ALL_ON, finale(false, true), true);
        assertThat(legacyAct5Off.allowsEntry("ACT5")).isFalse();
        StoryActGates finaleOff = new StoryActGates(new StoryActFlags(true, true, true, true, true, true, false), finale(true, true), true);
        assertThat(finaleOff.allowsEntry("FINALE")).isFalse();
        assertThat(finaleOff.finaleCompletionEnabled()).isFalse();
        assertThat(new StoryActGates(StoryActFlags.ALL_ON, finale(true, false), true).finaleCompletionEnabled()).isFalse();
        assertThat(new StoryActGates(StoryActFlags.ALL_ON, finale(true, true), false).businessRegistrationEnabled()).isFalse();
        assertThat(act4Off.allowsEntry("FREE_PLAY")).isTrue();
    }
}
