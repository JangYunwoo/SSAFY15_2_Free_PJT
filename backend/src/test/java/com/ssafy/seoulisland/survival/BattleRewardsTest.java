package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.Test;

/** 13번 7장 배틀로얄 순위 코인 규칙 (참가 &lt; 실력 · 기여, 상위 절반만 순위 코인, 작은 방은 줄임). */
class BattleRewardsTest {
    static BattleStore.Row row(int placement, int kills, long damage, double survived, boolean left) {
        return new BattleStore.Row(UUID.randomUUID(), placement, kills, damage, survived, left, true);
    }

    @Test
    void topHalfGetsRankCoinsBottomHalfOnlyParticipation() {
        assertThat(BattleRewards.coins(row(1, 0, 10, 60, false), 8)).isEqualTo(20 + 100);
        assertThat(BattleRewards.coins(row(2, 0, 10, 60, false), 8)).isEqualTo(20 + 75);
        assertThat(BattleRewards.coins(row(4, 0, 10, 60, false), 8)).isEqualTo(20 + 25);
        assertThat(BattleRewards.coins(row(5, 0, 10, 60, false), 8)).isEqualTo(20);
        assertThat(BattleRewards.coins(row(8, 0, 10, 60, false), 8)).isEqualTo(20);
    }

    @Test
    void killsAreCappedAndSmallRoomsHalveRankCoins() {
        assertThat(BattleRewards.coins(row(5, 9, 10, 60, false), 8)).as("처치 기여 최대 50").isEqualTo(20 + 50);
        assertThat(BattleRewards.coins(row(1, 0, 10, 60, false), 2)).as("2명 방 순위 코인 50%").isEqualTo(20 + 50);
        assertThat(BattleRewards.coins(row(2, 0, 10, 60, false), 2)).isEqualTo(20);
    }

    @Test
    void leaversAndIdlersGetNothing() {
        assertThat(BattleRewards.coins(row(1, 3, 100, 300, true), 8)).isZero();
        assertThat(BattleRewards.coins(row(8, 0, 0, 10, false), 8)).isZero();
        assertThat(BattleRewards.coins(row(8, 0, 0, 40, false), 8)).as("30초 넘게 버텼으면 참가").isEqualTo(20);
    }
}
