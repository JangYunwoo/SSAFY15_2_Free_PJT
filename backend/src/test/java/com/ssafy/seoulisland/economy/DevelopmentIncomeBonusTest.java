package com.ssafy.seoulisland.economy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

class DevelopmentIncomeBonusTest {
    @Test
    void each_threshold_uses_only_the_highest_earned_rate() {
        int[] xp = {0, 199, 200, 499, 500, 999, 1000, 1999, 2000, 5000};
        int[] expected = {0, 0, 5, 5, 10, 10, 15, 15, 20, 20};
        for (int i = 0; i < xp.length; i++) {
            assertThat(DevelopmentIncomeBonus.percent(xp[i])).as("xp=%s", xp[i]).isEqualTo(expected[i]);
        }
    }

    @Test
    void bonus_rounds_down_and_never_silently_wraps() {
        assertThat(DevelopmentIncomeBonus.amount(101, 20)).isEqualTo(121);
        assertThat(DevelopmentIncomeBonus.amount(19, 5)).isEqualTo(19);
        assertThat(DevelopmentIncomeBonus.amount(20, 5)).isEqualTo(21);
        assertThat(DevelopmentIncomeBonus.amount(0, 20)).isZero();
        assertThat(DevelopmentIncomeBonus.amount(-100, 20)).isEqualTo(-100);
        assertThat(DevelopmentIncomeBonus.amount(Long.MAX_VALUE / 2, 20)).isEqualTo(5534023222112865483L);
        assertThatThrownBy(() -> DevelopmentIncomeBonus.amount(Long.MAX_VALUE, 20))
                .isInstanceOf(ArithmeticException.class);
        assertThatThrownBy(() -> DevelopmentIncomeBonus.amount(100, -1))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> DevelopmentIncomeBonus.amount(100, 21))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void casino_lottery_refunds_and_loans_are_not_income() {
        assertThat(DevelopmentIncomeBonus.eligible(CoinReasonType.GAME_REWARD)).isTrue();
        assertThat(DevelopmentIncomeBonus.eligible(CoinReasonType.FISH_SALE)).isTrue();
        assertThat(DevelopmentIncomeBonus.eligible(CoinReasonType.CASINO_PRIZE)).isFalse();
        assertThat(DevelopmentIncomeBonus.eligible(CoinReasonType.CASINO_CHIP_SELL)).isFalse();
        assertThat(DevelopmentIncomeBonus.eligible(CoinReasonType.LOTTERY_PRIZE)).isFalse();
        assertThat(DevelopmentIncomeBonus.eligible(CoinReasonType.REFUND)).isFalse();
        assertThat(DevelopmentIncomeBonus.eligible(CoinReasonType.LOAN_DISBURSE)).isFalse();
        assertThat(DevelopmentIncomeBonus.eligible(CoinReasonType.ADMIN_ADJUSTMENT)).isFalse();
    }
}
