package com.ssafy.seoulisland.casino;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import org.junit.jupiter.api.Test;

class CasinoRulesTest {
    @Test void paytable_pays_sevens_and_triples() {
        assertThat(CasinoRules.WAGER).isEqualTo(100);
        assertThat(CasinoRules.payout(List.of(7, 7, 7))).isEqualTo(20_000);
        assertThat(CasinoRules.payout(List.of(0, 0, 0))).isEqualTo(3_800);
        assertThat(CasinoRules.payout(List.of(7, 7, 6))).isEqualTo(500);
        assertThat(CasinoRules.payout(List.of(6, 7, 6))).isEqualTo(100);
        assertThat(CasinoRules.payout(List.of(1, 2, 3))).isZero();
        assertThat(CasinoRules.payout(List.of(1, 1, 3))).isZero();
    }

    /** 13번 6장: 기대값 0.92 — 1,000가지를 모두 세고, 모든 배당이 칩(100냥) 단위인지 확인 */
    @Test void every_reel_combination_returns_exactly_ninety_two_percent() {
        long total = 0;
        for (int a = 0; a < 10; a++) for (int b = 0; b < 10; b++) for (int c = 0; c < 10; c++) {
            long payout = CasinoRules.payout(List.of(a, b, c));
            assertThat(payout % CasinoChipService.NYANG_PER_CHIP).isZero();
            total += payout;
        }
        assertThat(total).isEqualTo(92_000);
        assertThat(CasinoRules.expectedReturn()).isEqualTo(0.92);
    }

    @Test void invalid_reels_are_rejected() {
        assertThatThrownBy(() -> CasinoRules.payout(List.of(7, 7))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> CasinoRules.payout(List.of(7, 7, 10))).isInstanceOf(IllegalArgumentException.class);
    }
}
