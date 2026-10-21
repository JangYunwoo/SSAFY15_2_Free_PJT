package com.ssafy.seoulisland.casino;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import org.junit.jupiter.api.Test;

class CasinoRulesTest {
    @Test void only_triple_seven_pays_ten_thousand_bells() {
        assertThat(CasinoRules.WAGER).isEqualTo(100);
        assertThat(CasinoRules.payout(List.of(7, 7, 7))).isEqualTo(10_000);
        assertThat(CasinoRules.payout(List.of(7, 7, 6))).isZero();
        assertThat(CasinoRules.payout(List.of(0, 0, 0))).isZero();
    }

    @Test void invalid_reels_are_rejected() {
        assertThatThrownBy(() -> CasinoRules.payout(List.of(7, 7))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> CasinoRules.payout(List.of(7, 7, 10))).isInstanceOf(IllegalArgumentException.class);
    }
}
