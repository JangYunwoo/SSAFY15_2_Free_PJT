package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** 레이싱 경험치 점수표: 1위 10점, 한 순위마다 1점씩, 11위 이하 · 미완주 0. 레벨 = 1 + xp / 50. */
class RacingXpTest {
    @Test
    void pointsByPlace() {
        assertThat(RacingXpService.points(1, true)).isEqualTo(10);
        assertThat(RacingXpService.points(2, true)).isEqualTo(9);
        assertThat(RacingXpService.points(8, true)).isEqualTo(3);
        assertThat(RacingXpService.points(10, true)).isEqualTo(1);
        assertThat(RacingXpService.points(11, true)).isZero();
        assertThat(RacingXpService.points(1, false)).isZero();
        assertThat(RacingXpService.points(null, true)).isZero();
    }

    @Test
    void soloPointsNeedVerifiedFinishAndStopAtDailyCap() {
        // 순위 있는 혼자 판 = 순위 점수, 순위 없는 판 = 완주 점수
        assertThat(RacingXpService.soloPoints(1, true, 90.0, 0)).isEqualTo(10);
        assertThat(RacingXpService.soloPoints(null, true, 90.0, 0)).isEqualTo(RacingXpService.SOLO_FINISH_POINTS);
        // 미완주 · 짧은 판 0
        assertThat(RacingXpService.soloPoints(null, false, 90.0, 0)).isZero();
        assertThat(RacingXpService.soloPoints(null, true, null, 0)).isZero();
        assertThat(RacingXpService.soloPoints(null, true, RacingXpService.MIN_SOLO_SECONDS - 1, 0)).isZero();
        // 하루 상한: 남은 만큼만
        assertThat(RacingXpService.soloPoints(1, true, 90.0, RacingXpService.SOLO_DAILY_CAP - 4)).isEqualTo(4);
        assertThat(RacingXpService.soloPoints(1, true, 90.0, RacingXpService.SOLO_DAILY_CAP)).isZero();
    }

    @Test
    void classesUnlockByLevelPeakTierOrF1Model() {
        // racing-tiers.json unlockLevel: 카트 1 · 투어링 2 · GT3 4 · F1 6
        assertThat(RacingLeagueData.unlockLevel("silver")).isEqualTo(1);
        assertThat(RacingLeagueData.unlockLevel("gold")).isEqualTo(2);
        assertThat(RacingLeagueData.unlockLevel("platinum")).isEqualTo(4);
        assertThat(RacingLeagueData.unlockLevel("diamond")).isEqualTo(6);
        assertThat(RacingXpService.unlocked(1, "silver", false)).containsExactly("silver");
        assertThat(RacingXpService.unlocked(4, "silver", false)).containsExactly("silver", "gold", "platinum");
        assertThat(RacingXpService.unlocked(6, "silver", false)).containsExactly("silver", "gold", "platinum", "diamond");
        // 랭크로 오른 티어까지는 레벨과 상관없이 · 운영자/보상 F1 성능 모델은 F1
        assertThat(RacingXpService.unlocked(1, "platinum", false)).containsExactly("silver", "gold", "platinum");
        assertThat(RacingXpService.unlocked(1, "silver", true)).containsExactly("silver", "diamond");
        // 레벨이 오른 판: 새로 열린 클래스
        assertThat(RacingXpService.newlyUnlocked(1, 2)).containsExactly("gold");
        assertThat(RacingXpService.newlyUnlocked(3, 6)).containsExactly("platinum", "diamond");
        assertThat(RacingXpService.newlyUnlocked(2, 3)).isEmpty();
    }

    @Test
    void levels() {
        assertThat(RacingXpService.level(0)).isEqualTo(1);
        assertThat(RacingXpService.level(49)).isEqualTo(1);
        assertThat(RacingXpService.level(50)).isEqualTo(2);
        assertThat(RacingXpService.level(260)).isEqualTo(6);
    }
}
