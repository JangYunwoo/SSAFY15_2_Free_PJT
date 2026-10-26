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
    void levels() {
        assertThat(RacingXpService.level(0)).isEqualTo(1);
        assertThat(RacingXpService.level(49)).isEqualTo(1);
        assertThat(RacingXpService.level(50)).isEqualTo(2);
        assertThat(RacingXpService.level(260)).isEqualTo(6);
    }
}
