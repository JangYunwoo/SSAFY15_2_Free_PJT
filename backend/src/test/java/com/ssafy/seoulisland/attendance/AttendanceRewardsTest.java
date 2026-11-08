package com.ssafy.seoulisland.attendance;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;

import org.junit.jupiter.api.Test;

/** 출석 보상표 · 연속 계산 (DB 없이) */
class AttendanceRewardsTest {
    private static final LocalDate TODAY = LocalDate.of(2026, 11, 8);

    @Test
    void sevenDaysCoinsHairByGenderTitleEyesAndZipUp() {
        assertThat(AttendanceRewards.REWARDS).hasSize(7);
        for (int i = 0; i < 7; i++) assertThat(AttendanceRewards.REWARDS.get(i).day()).isEqualTo(i + 1);
        assertThat(AttendanceRewards.of(1).coins()).isEqualTo(100);
        assertThat(AttendanceRewards.of(2).hairFor("m")).as("남자 까까머리").isEqualTo("hair_buzz");
        assertThat(AttendanceRewards.of(2).hairFor("f")).as("여자 양갈래").isEqualTo("hair_twintail");
        assertThat(AttendanceRewards.of(3).titleLabel()).isEqualTo("서울섬 단골");
        assertThat(AttendanceRewards.of(4).coins()).isEqualTo(200);
        assertThat(AttendanceRewards.of(5).items()).isEqualTo(List.of("eyes_cool"));
        assertThat(AttendanceRewards.of(6).items()).isEqualTo(List.of("zipup_black_over"));
        assertThat(AttendanceRewards.of(7).titleLabel()).isEqualTo("서울섬 원주민");
        assertThat(AttendanceRewards.REWARDS.stream().filter(AttendanceRewards.Reward::big).map(AttendanceRewards.Reward::day)).containsExactly(7);
        assertThat(AttendanceRewards.REWARDS.stream().mapToInt(AttendanceRewards.Reward::coins).sum()).as("냥 합계").isEqualTo(300);
    }

    @Test
    void streakGoesUpDailyResetsAfterAGapAndStartsOverAfterDaySeven() {
        assertThat(AttendanceRewards.dayFor(0, null, TODAY)).as("처음").isEqualTo(1);
        assertThat(AttendanceRewards.dayFor(3, TODAY.minusDays(1), TODAY)).as("어제 3일째 → 오늘 4일째").isEqualTo(4);
        assertThat(AttendanceRewards.dayFor(3, TODAY, TODAY)).as("오늘 이미 받음").isEqualTo(3);
        assertThat(AttendanceRewards.dayFor(5, TODAY.minusDays(2), TODAY)).as("하루 건너뜀").isEqualTo(1);
        assertThat(AttendanceRewards.dayFor(7, TODAY.minusDays(1), TODAY)).as("7일째 다음 날").isEqualTo(1);

        assertThat(AttendanceRewards.stamped(0, null, TODAY)).isZero();
        assertThat(AttendanceRewards.stamped(3, TODAY.minusDays(1), TODAY)).as("이어지는 중").isEqualTo(3);
        assertThat(AttendanceRewards.stamped(3, TODAY, TODAY)).isEqualTo(3);
        assertThat(AttendanceRewards.stamped(5, TODAY.minusDays(2), TODAY)).as("끊김").isZero();
        assertThat(AttendanceRewards.stamped(7, TODAY.minusDays(1), TODAY)).as("한 바퀴 끝").isZero();
    }
}
