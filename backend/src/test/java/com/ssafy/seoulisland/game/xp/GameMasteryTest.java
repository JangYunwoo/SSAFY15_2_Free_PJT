package com.ssafy.seoulisland.game.xp;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;

/** 숙련 레벨 곡선 · 표시 등급 · 칭호 단계 · 게임별 기본 경험치. */
class GameMasteryTest {
    @Test
    void 레벨_곡선은_10_25_50이_의미있는_간격() {
        assertThat(GameMastery.xpForLevel(1)).isZero();
        assertThat(GameMastery.xpForLevel(2)).isEqualTo(20);
        assertThat(GameMastery.xpForLevel(3)).isEqualTo(45);
        assertThat(GameMastery.xpForLevel(10)).isEqualTo(360);
        assertThat(GameMastery.xpForLevel(25)).isEqualTo(1860);
        assertThat(GameMastery.xpForLevel(50)).isEqualTo(6860);
        assertThat(GameMastery.level(0)).isEqualTo(1);
        assertThat(GameMastery.level(19)).isEqualTo(1);
        assertThat(GameMastery.level(20)).isEqualTo(2);
        assertThat(GameMastery.level(359)).isEqualTo(9);
        assertThat(GameMastery.level(360)).isEqualTo(10);
        assertThat(GameMastery.level(Integer.MAX_VALUE)).isEqualTo(GameMastery.MAX_LEVEL);
    }

    @Test
    void 등급과_다음_칭호_단계() {
        assertThat(GameMastery.tier(1)).isEqualTo(GameMastery.Tier.BRONZE);
        assertThat(GameMastery.tier(10)).isEqualTo(GameMastery.Tier.SILVER);
        assertThat(GameMastery.tier(25)).isEqualTo(GameMastery.Tier.GOLD);
        assertThat(GameMastery.tier(50)).isEqualTo(GameMastery.Tier.PLATINUM);
        assertThat(GameMastery.tier(80)).isEqualTo(GameMastery.Tier.DIAMOND);
        assertThat(GameMastery.Tier.GOLD.label()).isEqualTo("골드");
        assertThat(GameMastery.nextMilestone(1)).isEqualTo(10);
        assertThat(GameMastery.nextMilestone(10)).isEqualTo(25);
        assertThat(GameMastery.nextMilestone(50)).isNull();
        assertThat(GameMastery.milestonesCrossed(9, 26)).isEqualTo(List.of(10, 25));
        assertThat(GameMastery.milestonesCrossed(10, 11)).isEmpty();
    }

    @Test
    void 게임별_기본_경험치() {
        UUID id = UUID.randomUUID(), me = UUID.randomUUID();
        assertThat(GameXpService.minigame(id, me, "fruit", 0, false, 30).outcome()).isEqualTo(GameXpService.Outcome.LOSS);
        assertThat(GameXpService.minigame(id, me, "fruit", 0, false, 30).xp()).isEqualTo(2);
        assertThat(GameXpService.minigame(id, me, "fruit", 120, false, 30).xp()).isEqualTo(11);
        assertThat(GameXpService.minigame(id, me, "fruit", 120, true, 30).xp()).isEqualTo(16);
        assertThat(GameXpService.minigame(id, me, "fruit", 1_000_000, true, 30).xp()).isEqualTo(20);

        assertThat(GameXpService.survival(id, me, true, false, 300, 2, 900).xp()).isZero();
        assertThat(GameXpService.survival(id, me, true, false, 300, 2, 900).reason()).isEqualTo("inactive");
        assertThat(GameXpService.survival(id, me, true, true, 300, 3, 900).gameId()).isEqualTo("survivalcoop");
        assertThat(GameXpService.survival(id, me, false, true, 300, 3, 900).xp()).isEqualTo(40);

        assertThat(GameXpService.duckboatRoom(id, me, 1, true, false, 60.0).outcome()).isEqualTo(GameXpService.Outcome.WIN);
        assertThat(GameXpService.duckboatRoom(id, me, 1, true, false, 60.0).xp()).isEqualTo(20);
        assertThat(GameXpService.duckboatRoom(id, me, 3, true, false, 60.0).xp()).isEqualTo(16);
        assertThat(GameXpService.duckboatRoom(id, me, 1, true, true, 60.0).xp()).isZero();
        assertThat(GameXpService.duckboatRoom(id, me, 5, false, false, null).xp()).isEqualTo(2);

        assertThat(GameXpService.racing(id, me, 10, 1, true, 90.0).xp()).isEqualTo(20);
        assertThat(GameXpService.racing(id, me, 0, null, true, 90.0).xp()).isEqualTo(6);
        assertThat(GameXpService.racing(id, me, 0, null, false, null).outcome()).isEqualTo(GameXpService.Outcome.LOSS);
        assertThat(GameXpService.racing(id, me, 0, null, false, null).gameId()).isEqualTo("kart");
    }
}
