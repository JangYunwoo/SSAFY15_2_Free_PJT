package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.mvp.ApiProblem;

/** 분당 순수익 · 판매 견적 계산 규칙 (DB 없이). */
class PropertyIncomeTest {
    static final Instant T0 = Instant.parse("2026-10-01T00:00:00Z");

    @Test void fifty_nine_seconds_pay_nothing_and_keep_the_cursor() {
        var s = PropertyIncome.settle(T0, T0.plusSeconds(59), 40, 15, 24, true);
        assertThat(s.wholeMinutes()).isZero();
        assertThat(s.amount()).isZero();
        assertThat(s.moves()).isFalse();
        assertThat(s.cursor()).isEqualTo(T0);
    }

    @Test void one_minute_pays_one_cycle_and_keeps_the_leftover_seconds() {
        var s = PropertyIncome.settle(T0, T0.plusSeconds(60), 40, 15, 24, true);
        assertThat(s.amount()).isEqualTo(25);
        assertThat(s.cursor()).isEqualTo(T0.plusSeconds(60));
        var partial = PropertyIncome.settle(T0, T0.plusSeconds(2 * 60 + 59), 40, 15, 24, true);
        assertThat(partial.amount()).isEqualTo(50);
        assertThat(partial.cursor()).as("남은 59초는 다음으로").isEqualTo(T0.plusSeconds(2 * 60));
    }

    @Test void offline_cap_pays_24_minutes_and_drops_the_rest() {
        Instant now = T0.plusSeconds(30 * 60 + 20);
        var s = PropertyIncome.settle(T0, now, 40, 15, 24, true);
        assertThat(s.wholeMinutes()).isEqualTo(24);
        assertThat(s.amount()).isEqualTo(24 * 25);
        assertThat(s.cursor()).as("cap 을 넘긴 시간은 버리고 지금으로").isEqualTo(now);
        var exactly = PropertyIncome.settle(T0, T0.plusSeconds(24 * 60), 40, 15, 24, true);
        assertThat(exactly.cursor()).isEqualTo(T0.plusSeconds(24 * 60));
    }

    @Test void one_second_sixty_times_equals_one_minute() {
        Instant cursor = T0, now = T0;
        long total = 0;
        for (int i = 0; i < 60; i++) {
            now = now.plusSeconds(1);
            var s = PropertyIncome.settle(cursor, now, 12, 6, 24, true);
            total += s.amount();
            cursor = s.cursor();
        }
        var once = PropertyIncome.settle(T0, T0.plusSeconds(60), 12, 6, 24, true);
        assertThat(total).isEqualTo(once.amount()).isEqualTo(6);
        assertThat(cursor).isEqualTo(once.cursor());
    }

    @Test void net_is_not_floor_of_parts_and_deficit_pays_zero() {
        assertThat(PropertyIncome.net(12, 6)).isEqualTo(6);
        assertThat(PropertyIncome.net(5, 9)).as("적자는 0, 잔액 차감 없음").isZero();
        var deficit = PropertyIncome.settle(T0, T0.plusSeconds(5 * 60), 5, 9, 24, true);
        assertThat(deficit.amount()).isZero();
        assertThat(deficit.cursor()).as("지급 0 이어도 경과한 시간만큼 커서는 간다").isEqualTo(T0.plusSeconds(5 * 60));
    }

    @Test void inactive_property_earns_nothing() {
        var s = PropertyIncome.settle(T0, T0.plusSeconds(10 * 60), 40, 15, 24, false);
        assertThat(s.amount()).isZero();
        assertThat(s.moves()).isFalse();
    }

    @Test void clock_going_backwards_is_zero() {
        assertThat(PropertyIncome.settle(T0, T0.minusSeconds(7200), 40, 15, 24, true).amount()).isZero();
    }

    @Test void overflow_is_a_domain_error() {
        assertThatThrownBy(() -> PropertyIncome.settle(T0, T0.plusSeconds(24 * 60), Long.MAX_VALUE, 0, 24, true))
                .isInstanceOf(ApiProblem.class).extracting("code").isEqualTo("ARITHMETIC_OVERFLOW");
        assertThatThrownBy(() -> PropertyIncome.add(Long.MAX_VALUE, 1)).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> PropertyIncome.quote(Long.MAX_VALUE, 9000, 500, 0)).isInstanceOf(ApiProblem.class);
    }

    @Test void sell_quote_and_payback() {
        var q = PropertyIncome.quote(1500, 9000, 500, 0);
        assertThat(q.gross()).isEqualTo(1350);
        assertThat(q.fee()).isEqualTo(75);
        assertThat(q.payout()).isEqualTo(1275);
        assertThat(q.paybackMinutes()).isNull();
        assertThat(PropertyIncome.quote(3000, 9000, 500, 6).paybackMinutes()).isEqualTo(500);
        assertThat(PropertyIncome.quote(8000, 9000, 500, 25).paybackMinutes()).isEqualTo(320);
        assertThat(PropertyIncome.payback(10, 3)).as("올림").isEqualTo(4);
        assertThat(PropertyIncome.quote(1001, 500, 900, 0).payout()).as("수수료가 더 크면 0").isZero();
    }
}
