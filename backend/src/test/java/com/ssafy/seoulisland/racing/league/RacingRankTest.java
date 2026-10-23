package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.racing.league.RacingRank.Profile;

/** 레이싱 리그 4b 랭크 규칙 (순수 함수). */
class RacingRankTest {

    @Test
    void rpTableAndTierScales() {
        assertThat(RacingRank.rpDelta("gold", 1, 8)).isEqualTo(40);
        assertThat(RacingRank.rpDelta("gold", 8, 8)).isEqualTo(-28);
        assertThat(RacingRank.rpDelta("diamond", 1, 8)).isEqualTo(32); // 오르는 폭 ×0.8
        assertThat(RacingRank.rpDelta("silver", 8, 8)).isEqualTo(-14); // 내리는 폭 ×0.5
        // 4명: 순위를 8명 표 위치로 · 폭 3/7
        assertThat(RacingRank.rpDelta("gold", 1, 4)).isEqualTo(17);
        assertThat(RacingRank.rpDelta("gold", 4, 4)).isEqualTo(-12);
        assertThat(RacingRank.rpDelta("gold", 1, 1)).isZero();
    }

    @Test
    void rpClampsAndDiamondStopsAt1000() {
        var o = RacingRank.apply(new Profile("diamond", 990, null, 0, 0, "diamond"), 1, 8);
        assertThat(o.after().rp()).isEqualTo(1000);
        assertThat(o.after().series()).isNull();
        var silver = RacingRank.apply(new Profile("silver", 5, null, 0, 0, "silver"), 8, 8);
        assertThat(silver.after().rp()).isZero();
        assertThat(silver.event()).isNull();
    }

    @Test
    void aiFieldIsDeterministicAndRankCounts() {
        var a = RacingRank.aiField("gold", new BigDecimal("90"), 3, 7, 42);
        var b = RacingRank.aiField("gold", new BigDecimal("90"), 3, 7, 42);
        assertThat(a).isEqualTo(b);
        assertThat(a).hasSize(7);
        assertThat(a.get(0).time()).isLessThan(a.get(6).time());
        assertThat(RacingRank.rankAgainst(a, new BigDecimal("1"))).isEqualTo(1);
        assertThat(RacingRank.rankAgainst(a, null)).isEqualTo(8);
        assertThat(RacingRank.rankAgainst(a, a.get(2).time().add(BigDecimal.ONE))).isEqualTo(4);
    }
}
