package com.ssafy.seoulisland.loan;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;

import org.junit.jupiter.api.Test;

class LoanRulesTest {
    static final Duration DAY = Duration.ofDays(1);
    static final Instant T0 = Instant.parse("2026-10-20T00:00:00Z");

    @Test void headroom_is_seventy_percent_of_price_minus_debt() {
        assertThat(LoanRules.headroom(1500, 0, 70)).isEqualTo(1050);
        assertThat(LoanRules.headroom(1500, 1000, 70)).isEqualTo(50);
        assertThat(LoanRules.headroom(1500, 1200, 70)).isZero();
    }

    @Test void headroom_and_cash_limit_follow_the_configured_ltv_and_cap() {
        assertThat(LoanRules.headroom(1500, 0, 50)).isEqualTo(750);
        assertThat(LoanRules.headroom(1500, 800, 50)).isZero();
        assertThat(LoanRules.headroom(1500, 0, 99)).isEqualTo(1485);
        assertThat(LoanRules.cashLimit(5000, 0, 70, 500)).as("1회 최대에 걸림").isEqualTo(500);
        assertThat(LoanRules.cashLimit(5000, 3400, 70, 500)).as("집 한도에 걸림").isEqualTo(100);
        assertThat(LoanRules.cashLimit(5000, 0, 70, 300)).isEqualTo(300);
    }

    @Test void default_properties_equal_the_old_constants() {
        var d = LoanProperties.defaults();
        assertThat(d.ltvPct()).isEqualTo(70);
        assertThat(d.dailyRateBps()).isEqualTo(100);
        assertThat(d.termDays()).isEqualTo(14);
        assertThat(d.graceDays()).isEqualTo(7);
        assertThat(d.minCash()).isEqualTo(10);
        assertThat(d.maxCash()).isEqualTo(500);
        assertThat(d.maxActive()).isEqualTo(3);
        assertThat(d.dayMinutes()).isEqualTo(1440);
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
