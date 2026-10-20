package com.ssafy.seoulisland.loan;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;

import org.junit.jupiter.api.Test;

class LoanRulesTest {
    static final Duration DAY = Duration.ofDays(1);
    static final Instant T0 = Instant.parse("2026-10-20T00:00:00Z");

    @Test void headroom_is_seventy_percent_of_price_minus_debt() {
        assertThat(LoanRules.headroom(1500, 0)).isEqualTo(1050);
        assertThat(LoanRules.headroom(1500, 1000)).isEqualTo(50);
        assertThat(LoanRules.headroom(1500, 1200)).isZero();
    }

    @Test void daily_interest_rounds_up_and_stops_at_zero() {
        assertThat(LoanRules.dailyInterest(1000, 100)).isEqualTo(10);
        assertThat(LoanRules.dailyInterest(150, 100)).isEqualTo(2);   // 1.5 → 2
        assertThat(LoanRules.dailyInterest(1, 100)).isEqualTo(1);
        assertThat(LoanRules.dailyInterest(0, 100)).isZero();
    }

    @Test void accrual_counts_only_full_days_and_stops_at_foreclosure() {
        Instant foreclose = T0.plus(Duration.ofDays(21));
        var none = LoanRules.accrue(1000, 100, T0, T0.plus(Duration.ofHours(23)), foreclose, DAY);
        assertThat(none.days()).isZero();
        assertThat(none.accruedUntil()).isEqualTo(T0);
        var three = LoanRules.accrue(1000, 100, T0, T0.plus(Duration.ofHours(3 * 24 + 5)), foreclose, DAY);
        assertThat(three.days()).isEqualTo(3);
        assertThat(three.interest()).isEqualTo(30);
        assertThat(three.accruedUntil()).isEqualTo(T0.plus(Duration.ofDays(3))); // 남은 5시간은 다음으로
        var capped = LoanRules.accrue(1000, 100, T0, T0.plus(Duration.ofDays(40)), foreclose, DAY);
        assertThat(capped.days()).isEqualTo(21);
    }

    @Test void payment_goes_to_interest_first_and_never_overpays() {
        assertThat(LoanRules.split(50, 6, 200)).isEqualTo(new LoanRules.Payment(6, 44));
        assertThat(LoanRules.split(3, 6, 200)).isEqualTo(new LoanRules.Payment(3, 0));
        assertThat(LoanRules.split(1000, 6, 200)).isEqualTo(new LoanRules.Payment(6, 200));
        assertThat(LoanRules.split(1000, 6, 200).total()).isEqualTo(206);
    }
}
