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
        var a = RacingRank.aiField("gold", new BigDecimal("90"), new BigDecimal("3"), 3, 7, 42);
        var b = RacingRank.aiField("gold", new BigDecimal("90"), new BigDecimal("3"), 3, 7, 42);
        assertThat(a).isEqualTo(b);
        assertThat(a).hasSize(7);
        assertThat(a.get(0).time()).isLessThan(a.get(6).time());
        assertThat(RacingRank.rankAgainst(a, new BigDecimal("1"))).isEqualTo(1);
        assertThat(RacingRank.rankAgainst(a, null)).isEqualTo(8);
        assertThat(RacingRank.rankAgainst(a, a.get(2).time().add(BigDecimal.ONE))).isEqualTo(4);
    }

    /** 서버 AI 기록 기준: 노출된 실제 맵은 모두 잰 AI 랩(이론 랩보다 느림) · 출발 손실이 있고, 사다리 첫 칸도 그 AI 가 낼 수 있는 시간. */
    @Test
    void aiFieldUsesMeasuredAiLapsSoScreenAiCanKeepUp() {
        for (String tier : RacingLeagueData.TIERS) {
            for (String mapId : RacingLeagueData.realMapIds(tier)) {
                var ref = RacingLeagueData.resolve(tier, mapId, java.time.LocalDate.now(RacingLeagueService.KST));
                assertThat(ref.aiLap()).as(tier + "/" + mapId).isGreaterThan(ref.refLap());
                assertThat(ref.aiStart().signum()).as(tier + "/" + mapId).isGreaterThanOrEqualTo(0);
                var field = RacingRank.aiField(tier, ref.aiLap(), ref.aiStart(), 3, 9, 1);
                // 가장 빠른 AI 도 페이스 1 기록(랩 × 3 + 출발 손실)보다 느림 → 화면 속 AI(최고 페이스 1.1)가 따라갈 수 있다
                double paceOne = ref.aiLap().doubleValue() * 3 + ref.aiStart().doubleValue();
                assertThat(field.get(0).time().doubleValue()).as(tier + "/" + mapId).isGreaterThan(paceOne);
            }
            var seed = RacingLeagueData.resolve(tier, "random-" + tier + "-" + RacingLeagueData.poolSeeds(tier).get(0), java.time.LocalDate.now(RacingLeagueService.KST));
            assertThat(seed.aiLap()).isGreaterThan(seed.refLap());
        }
    }

    /** 맵 고르기 · 방 · 랭크전에 내놓는 맵 = 동글스울 지도 코스 (클래스마다 4곳 이상 — 카트 5 · 투어링 4 · GT3 4 · F1 6, 기록 맵의 부분 집합) · 랭크전은 늘 그 맵에서. */
    @Test
    void offeredMapsAreSeoulIslandCoursesAndRankedUsesThem() {
        assertThat(RacingRank.REAL_MAP_SHARE).isEqualTo(1.0);
        for (String tier : RacingLeagueData.TIERS) {
            var offered = RacingLeagueData.offeredMaps(tier);
            assertThat(offered).as(tier).hasSizeGreaterThanOrEqualTo(4);
            assertThat(offered).as(tier).allMatch(id -> id.startsWith("seoul-isl-"));
            assertThat(RacingLeagueData.realMaps(tier)).as(tier).containsAll(offered);
        }
    }
}
