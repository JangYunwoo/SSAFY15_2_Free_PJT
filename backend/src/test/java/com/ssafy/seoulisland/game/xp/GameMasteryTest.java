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
        assertThat(GameMastery.level(6859)).isEqualTo(49);
        assertThat(GameMastery.level(6860)).isEqualTo(50);
        assertThat(GameMastery.level(Integer.MAX_VALUE)).isEqualTo(50);
        assertThat(GameMastery.MAX_LEVEL).isEqualTo(50);
    }

    @Test
    void 등급과_다음_칭호_단계() {
        assertThat(GameMastery.tier(1)).isEqualTo(GameMastery.Tier.BRONZE);
        assertThat(GameMastery.tier(10)).isEqualTo(GameMastery.Tier.SILVER);
        assertThat(GameMastery.tier(9)).isEqualTo(GameMastery.Tier.BRONZE);
        assertThat(GameMastery.tier(19)).isEqualTo(GameMastery.Tier.SILVER);
        assertThat(GameMastery.tier(20)).isEqualTo(GameMastery.Tier.GOLD);
        assertThat(GameMastery.tier(29)).isEqualTo(GameMastery.Tier.GOLD);
        assertThat(GameMastery.tier(30)).isEqualTo(GameMastery.Tier.PLATINUM);
        assertThat(GameMastery.tier(39)).isEqualTo(GameMastery.Tier.PLATINUM);
        assertThat(GameMastery.tier(40)).isEqualTo(GameMastery.Tier.DIAMOND);
        assertThat(GameMastery.tier(50)).isEqualTo(GameMastery.Tier.DIAMOND);
        assertThat(GameMastery.Tier.GOLD.label()).isEqualTo("골드");
        assertThat(GameMastery.nextMilestone(1)).isEqualTo(10);
        assertThat(GameMastery.nextMilestone(10)).isEqualTo(25);
        assertThat(GameMastery.nextMilestone(50)).isNull();
        assertThat(GameMastery.milestonesCrossed(9, 26)).isEqualTo(List.of(10, 25));
        assertThat(GameMastery.milestonesCrossed(10, 11)).isEmpty();
    }

    @Test
    void 시간당_상한은_Lv50까지_12에서_18시간() {
        assertThat(GameXpService.timeCap(60)).isEqualTo(9);
        assertThat(GameXpService.timeCap(30)).isEqualTo(5);
        assertThat(GameXpService.timeCap(1)).isEqualTo(1);
        // 상한으로 받아도 12시간은 넘고, 상한의 70% 만 받아도 18시간 안
        double hoursAtCap = GameMastery.xpForLevel(50) / (GameXpService.XP_PER_MINUTE_CAP * 60.0);
        assertThat(hoursAtCap).isGreaterThanOrEqualTo(12.0);
        assertThat(hoursAtCap / 0.7).isLessThanOrEqualTo(18.5);
        // 5분 판과 20분 판의 시간당 상한이 같다
        assertThat(GameXpService.timeCap(300) * 4).isEqualTo(GameXpService.timeCap(1200));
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
        assertThat(GameXpService.duckboatRoom(id, me, 1, true, false, 60.0).xp()).isEqualTo(40);
        assertThat(GameXpService.duckboatRoom(id, me, 3, true, false, 60.0).xp()).isEqualTo(32);
        assertThat(GameXpService.duckboatRoom(id, me, 1, true, true, 60.0).xp()).isZero();
        assertThat(GameXpService.duckboatRoom(id, me, 5, false, false, null).xp()).isZero();
        assertThat(GameXpService.duckboatRoom(id, me, 5, false, false, null).reason()).isEqualTo("dnf");

        assertThat(GameXpService.racing(id, me, 10, 1, true, 90.0).xp()).isEqualTo(40);
        assertThat(GameXpService.racing(id, me, 3, 8, true, 90.0).xp()).isEqualTo(12);
        assertThat(GameXpService.racing(id, me, 0, null, true, 90.0).xp()).isEqualTo(12);
        assertThat(GameXpService.racing(id, me, 0, null, false, null).outcome()).isEqualTo(GameXpService.Outcome.LOSS);
        // 미완주는 숙련 0 (정상 완주만 레이싱 영구 숙련에 쌓인다)
        assertThat(GameXpService.racing(id, me, 0, null, false, null).xp()).isZero();
        assertThat(GameXpService.racing(id, me, 0, null, false, null).reason()).isEqualTo("dnf");
        assertThat(GameXpService.racing(id, me, 0, null, false, null).gameId()).isEqualTo("kart");
    }

    @Test
    void 순위_점수는_1위_10점에서_한_순위마다_1점씩_최소_1() {
        assertThat(GameMastery.placementPoints(1)).isEqualTo(10);
        assertThat(GameMastery.placementPoints(2)).isEqualTo(9);
        assertThat(GameMastery.placementPoints(8)).isEqualTo(3);
        assertThat(GameMastery.placementPoints(10)).isEqualTo(1);
        assertThat(GameMastery.placementPoints(15)).isEqualTo(1);
        assertThat(GameMastery.placementPoints(0)).isZero();
        assertThat(GameMastery.placementXp(1)).isEqualTo(10 * GameMastery.DEFAULT_PLACEMENT_MULTIPLIER);
        try {
            GameMastery.placementMultiplier(2);
            assertThat(GameMastery.placementXp(1)).isEqualTo(20);
            GameMastery.placementMultiplier(0);
            assertThat(GameMastery.placementMultiplier()).isEqualTo(1);
        } finally {
            GameMastery.placementMultiplier(GameMastery.DEFAULT_PLACEMENT_MULTIPLIER);
        }
    }

    /** 2번작업 5단계: 레이싱 영구 숙련(kart Lv 50)은 정상 플레이 12~18시간. 3분 판 · 대기 25% (시간당 15판) 기준. */
    @Test
    void racingMasteryTakesTwelveToEighteenHoursOfNormalPlay() {
        UUID id = UUID.randomUUID(), me = UUID.randomUUID();
        int need = GameMastery.xpForLevel(GameMastery.MAX_LEVEL);
        int cap = GameXpService.timeCap(180);
        // 중위권(4위 · 점수 7) 평범한 판과 상위권(1위) 판 모두 판당 시간 상한에 닿는다
        int midXp = Math.min(cap, GameXpService.racing(id, me, 7, 4, true, 180.0).xp());
        int lowXp = Math.min(cap, GameXpService.racing(id, me, 3, 8, true, 180.0).xp());
        double midHours = need / (midXp * 15.0);
        double lowHours = need / (lowXp * 15.0);
        double fastHours = need / (cap * 18.0); // 대기가 짧은 숙련자 (시간당 18판)
        assertThat(midHours).isBetween(12.0, 18.0);
        assertThat(fastHours).isBetween(12.0, 18.0);
        assertThat(lowHours).isGreaterThan(midHours);
    }
}
