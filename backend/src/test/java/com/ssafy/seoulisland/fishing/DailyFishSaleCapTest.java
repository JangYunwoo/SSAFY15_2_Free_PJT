package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;

import org.junit.jupiter.api.Test;

/** 하루 생선 판매 한도: 남은 한도가 있으면 그 생선은 제값에 산다 · 다 차면 하나도 안 산다 */
class DailyFishSaleCapTest {
    private final DailyFishSaleCap cap = new DailyFishSaleCap(null, 100);

    @Test
    void takes_fish_in_order_while_some_of_the_cap_is_left() {
        assertThat(cap.take(List.of(40L, 40L, 40L, 40L), p -> p, 0)).hasSize(3);
        assertThat(cap.take(List.of(40L, 40L), p -> p, 70)).hasSize(1);
        // 마지막 한 마리는 한도를 넘어도 제값에 (참돔 한 마리 때문에 하루를 버리지 않게)
        assertThat(cap.take(List.of(305L), p -> p, 99)).containsExactly(305L);
        assertThat(cap.take(List.of(5L), p -> p, 100)).isEmpty();
        assertThat(cap.take(List.of(5L), p -> p, 180)).isEmpty();
    }

    @Test
    void view_counts_down_to_zero_and_resets_at_five_am_seoul() {
        Instant now = Instant.parse("2026-10-29T03:00:00Z"); // 서울 12:00
        assertThat(cap.view(30, now)).containsEntry("remaining", 70L).containsEntry("cap", 100L)
                .containsEntry("resetAt", "2026-10-29T20:00:00Z");
        assertThat(cap.view(250, now)).containsEntry("remaining", 0L);
        assertThat(cap.limitReached(100, now).code()).isEqualTo(DailyFishSaleCap.LIMIT_CODE);
    }

    @Test
    void off_by_default_buys_every_fish_and_hides_the_limit() {
        DailyFishSaleCap off = new DailyFishSaleCap(null, 100, false);
        assertThat(off.take(List.of(40L, 40L, 400L), p -> p, 5000)).containsExactly(40L, 40L, 400L);
        assertThat(off.view(5000, Instant.parse("2026-10-29T03:00:00Z"))).containsEntry("enabled", false);
        assertThat(cap.view(0, Instant.parse("2026-10-29T03:00:00Z"))).containsEntry("enabled", true);
    }
}
