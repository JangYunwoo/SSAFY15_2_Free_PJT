package com.ssafy.seoulisland.lottery;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.List;

import org.junit.jupiter.api.Test;

class LotteryRulesTest {
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    @Test void normalize_sorts_and_rejects_bad_picks() {
        assertThat(LotteryRules.normalize(List.of(18, 3, 7, 12))).containsExactly(3, 7, 12, 18);
        assertThat(LotteryRules.normalize(List.of(1, 1, 2, 3))).isNull();
        assertThat(LotteryRules.normalize(List.of(0, 1, 2, 3))).isNull();
        assertThat(LotteryRules.normalize(List.of(1, 2, 3, 21))).isNull();
        assertThat(LotteryRules.normalize(List.of(1, 2, 3))).isNull();
        assertThat(LotteryRules.normalize(List.of(1, 2, 3, 4, 5))).isNull();
        assertThat(LotteryRules.normalize(Arrays.asList(1, 2, null, 4))).isNull();
        assertThat(LotteryRules.normalize(null)).isNull();
    }

    @Test void winning_numbers_are_reproducible_from_the_seed() {
        String seed = "a".repeat(64);
        List<Integer> w = LotteryRules.winningNumbers(seed);
        assertThat(w).hasSize(4).doesNotHaveDuplicates().isSorted().allMatch(x -> x >= 1 && x <= 20);
        assertThat(LotteryRules.winningNumbers(seed)).isEqualTo(w);
        assertThat(LotteryRules.winningNumbers("b".repeat(64))).isNotEqualTo(w);
        assertThat(LotteryRules.sha256Hex("abc")).isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    @Test void rank_and_matches() {
        assertThat(LotteryRules.matches(List.of(1, 2, 3, 4), List.of(1, 2, 3, 9))).isEqualTo(3);
        assertThat(LotteryRules.rank(4)).isEqualTo(1);
        assertThat(LotteryRules.rank(3)).isEqualTo(2);
        assertThat(LotteryRules.rank(2)).isEqualTo(3);
        assertThat(LotteryRules.rank(1)).isZero();
        assertThat(LotteryRules.rank(0)).isZero();
    }

    @Test void split_never_creates_or_loses_bells() {
        int[][] cases = {{0, 0, 0}, {1, 0, 0}, {0, 3, 7}, {2, 1, 1}, {3, 3, 3}};
        for (long sales : new long[] {0, 100, 700, 1_234_500}) {
            for (long carry : new long[] {0, 1, 999}) {
                for (int[] w : cases) {
                    var s = LotteryRules.split(sales, carry, w);
                    // 1등 당첨금은 은행이 따로 낸다
                    assertThat(s.bankCut() + s.paid()).isEqualTo(sales + carry + LotteryRules.FIRST_PRIZE * w[0]);
                    assertThat(s.bankCut()).isNotNegative();
                    assertThat(s.leftover()).isZero();
                }
            }
        }
        var s = LotteryRules.split(1000, 50, new int[] {1, 2, 3});
        assertThat(s.tiers()).extracting(LotteryRules.Tier::each).containsExactly(4000L, 125L, 50L);
        assertThat(s.paid()).isEqualTo(4000 + 250 + 150);
        assertThat(s.bankCut()).isEqualTo(1050 - 400);
        // 1등이 둘이면 표마다 4,000냥
        assertThat(LotteryRules.split(200, 0, new int[] {2, 0, 0}).paid()).isEqualTo(8000);
        // 당첨자가 없는 등수 몫은 은행 몫 (이월 없음)
        var none = LotteryRules.split(1000, 50, new int[] {0, 0, 0});
        assertThat(none.paid()).isZero();
        assertThat(none.bankCut()).isEqualTo(1050);
    }

    @Test void pick_index_is_reproducible_and_in_range() {
        String seed = "c".repeat(64);
        for (int n = 1; n <= 30; n++) assertThat(LotteryRules.pickIndex(seed, n)).isBetween(0, n - 1).isEqualTo(LotteryRules.pickIndex(seed, n));
        assertThat(LotteryRules.pickIndex(seed, 1)).isZero();
    }

    @Test void next_draw_is_the_next_slot_after_now() {
        LocalTime nine = LocalTime.of(21, 0);
        // 서울 20:00 → 같은 날 21:00
        assertThat(LotteryRules.nextDrawAfter(Instant.parse("2026-10-20T11:00:00Z"), nine, SEOUL, 1440)).isEqualTo(Instant.parse("2026-10-20T12:00:00Z"));
        // 정각이면 다음 날
        assertThat(LotteryRules.nextDrawAfter(Instant.parse("2026-10-20T12:00:00Z"), nine, SEOUL, 1440)).isEqualTo(Instant.parse("2026-10-21T12:00:00Z"));
        // 서울 새벽 1시 → 그날 21:00
        assertThat(LotteryRules.nextDrawAfter(Instant.parse("2026-10-19T16:00:00Z"), nine, SEOUL, 1440)).isEqualTo(Instant.parse("2026-10-20T12:00:00Z"));
        // 5분마다
        assertThat(LotteryRules.nextDrawAfter(Instant.parse("2026-10-20T03:02:10Z"), nine, SEOUL, 5)).isEqualTo(Instant.parse("2026-10-20T03:05:00Z"));
        assertThat(LotteryRules.nextDrawAfter(Instant.parse("2026-10-20T13:59:59Z"), nine, SEOUL, 5)).isEqualTo(Instant.parse("2026-10-20T14:00:00Z"));
    }
}
