package com.ssafy.seoulisland.economy;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** 수입원 표 · 피로도 규칙 (DB 없음). */
class IncomeSourceTest {
    @Test
    void midGameHasAtLeastSixNormalEarnersAndCasinoIsNotIncome() {
        assertThat(IncomeSource.activeEarners()).hasSizeGreaterThanOrEqualTo(6).doesNotContain(IncomeSource.CASINO);
        assertThat(IncomeSource.CASINO.countsAsIncome).isFalse();
        assertThat(IncomeSource.incomeReasons()).doesNotContain("CASINO_PRIZE", "CASINO_CHIP_SELL", "MAIN_STORY_REWARD", "ADMIN_ADJUSTMENT")
                .contains("QUEST_REWARD", "GAME_REWARD", "FISH_SALE", "FARM_CROP_SELL");
        assertThat(IncomeSource.FARMING.hourlyNet()).isEqualTo(IncomeSource.FARMING.hourlyIncome - IncomeSource.FARMING.hourlyCost);
    }

    @Test
    void fatigueKeepsFirstRunsFullThenDecaysToFloor() {
        assertThat(IncomeFatigue.bpsForStreak(0, 5, 800, 5000)).isEqualTo(10_000);
        assertThat(IncomeFatigue.bpsForStreak(4, 5, 800, 5000)).isEqualTo(10_000);
        assertThat(IncomeFatigue.bpsForStreak(5, 5, 800, 5000)).isEqualTo(9_200);
        assertThat(IncomeFatigue.bpsForStreak(6, 5, 800, 5000)).isEqualTo(8_400);
        assertThat(IncomeFatigue.bpsForStreak(30, 5, 800, 5000)).isEqualTo(5_000);
        assertThat(IncomeFatigue.applyBps(125, 9_200)).isEqualTo(115);
        assertThat(IncomeFatigue.applyBps(0, 9_200)).isZero();
    }
}
