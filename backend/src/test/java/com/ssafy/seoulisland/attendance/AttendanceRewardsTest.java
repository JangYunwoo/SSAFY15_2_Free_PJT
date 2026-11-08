package com.ssafy.seoulisland.attendance;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;

import org.junit.jupiter.api.Test;

/** 출석 보상표 · 연속 계산 (DB 없이) */
class AttendanceRewardsTest {
    private static final LocalDate TODAY = LocalDate.of(2026, 11, 8);

    @Test
    void fourteenDaysWithMilestonesOnThreeSevenTenAndFourteen() {
        assertThat(AttendanceRewards.REWARDS).hasSize(14);
        for (int i = 0; i < 14; i++) assertThat(AttendanceRewards.REWARDS.get(i).day()).isEqualTo(i + 1);
        assertThat(AttendanceRewards.REWARDS.stream().filter(AttendanceRewards.Reward::big).map(AttendanceRewards.Reward::day)).containsExactly(3, 7, 10, 14);
        assertThat(AttendanceRewards.of(3).titleLabel()).as("3일 연속 칭호").isEqualTo("서울섬 단골");
        assertThat(AttendanceRewards.of(7).titleLabel()).isEqualTo("일주일 주민");
        assertThat(AttendanceRewards.of(14).titleCode()).as("14일째 칭호 없음").isNull();
        assertThat(AttendanceRewards.of(10).hair()).isTrue();
        assertThat(AttendanceRewards.of(14).coins()).isEqualTo(1000);
        assertThat(AttendanceRewards.REWARDS.stream().mapToInt(AttendanceRewards.Reward::coins).sum()).as("냥 합계").isEqualTo(4200);
    }

    @Test
    void streakGoesUpDailyResetsAfterAGapAndStartsOverAfterDayFourteen() {
        assertThat(AttendanceRewards.dayFor(0, null, TODAY)).as("처음").isEqualTo(1);
        assertThat(AttendanceRewards.dayFor(3, TODAY.minusDays(1), TODAY)).as("어제 3일째 → 오늘 4일째").isEqualTo(4);
        assertThat(AttendanceRewards.dayFor(3, TODAY, TODAY)).as("오늘 이미 받음").isEqualTo(3);
        assertThat(AttendanceRewards.dayFor(5, TODAY.minusDays(2), TODAY)).as("하루 건너뜀").isEqualTo(1);
        assertThat(AttendanceRewards.dayFor(14, TODAY.minusDays(1), TODAY)).as("14일째 다음 날").isEqualTo(1);

        assertThat(AttendanceRewards.stamped(0, null, TODAY)).isZero();
        assertThat(AttendanceRewards.stamped(3, TODAY.minusDays(1), TODAY)).as("이어지는 중").isEqualTo(3);
        assertThat(AttendanceRewards.stamped(3, TODAY, TODAY)).isEqualTo(3);
        assertThat(AttendanceRewards.stamped(5, TODAY.minusDays(2), TODAY)).as("끊김").isZero();
        assertThat(AttendanceRewards.stamped(14, TODAY.minusDays(1), TODAY)).as("한 바퀴 끝").isZero();
    }
}
