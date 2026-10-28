package com.ssafy.seoulisland.casino;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import org.junit.jupiter.api.Test;

class BlackjackRulesTest {
    @Test void aces_adjust_without_busting() {
        assertThat(BlackjackRules.value(List.of(12, 25, 7))).isEqualTo(21);
        assertThat(BlackjackRules.value(List.of(12, 8, 7))).isEqualTo(20);
        assertThat(BlackjackRules.natural(List.of(12, 7))).isFalse();
        assertThat(BlackjackRules.natural(List.of(12, 21))).isTrue();
        assertThatThrownBy(() -> BlackjackRules.value(List.of(52))).isInstanceOf(IllegalArgumentException.class);
    }

    @Test void dealer_stands_on_any_seventeen() {
        assertThat(BlackjackRules.dealerHits(List.of(12, 17))).isFalse();
        assertThat(BlackjackRules.dealerHits(List.of(7, 5))).isTrue();
    }

    @Test void payouts_cover_natural_win_push_and_bust() {
        assertThat(BlackjackRules.payout(List.of(12, 21), List.of(8, 5, 3), 100)).isEqualTo(250L);
        assertThat(BlackjackRules.payout(List.of(12, 21), List.of(25, 34), 100)).isEqualTo(100L);
        assertThat(BlackjackRules.payout(List.of(8, 5, 0), List.of(7, 6), 100)).isEqualTo(200L);
        assertThat(BlackjackRules.payout(List.of(8, 5), List.of(8, 31), 100)).isEqualTo(100L);
        assertThat(BlackjackRules.payout(List.of(8, 5, 10), List.of(8, 31), 100)).isZero();
    }
}
