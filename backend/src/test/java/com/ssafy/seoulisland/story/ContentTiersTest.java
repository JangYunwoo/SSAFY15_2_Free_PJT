package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalDate;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.game.ContentTier;
import com.ssafy.seoulisland.game.GameCatalog;

class ContentTiersTest {
    @Test
    void everyCatalogGameHasATierAndLockMessagesNameTheExactAct() {
        assertThat(GameCatalog.all().values()).allSatisfy(game -> assertThat(game.tier()).isNotNull());
        assertThat(ContentTiers.tierOf("fruit")).contains(ContentTier.C);
        assertThat(ContentTiers.tierOf("soccer")).contains(ContentTier.B);
        assertThat(ContentTiers.tierOf("survival")).contains(ContentTier.A);
        assertThat(ContentTiers.tierOf("RACING")).contains(ContentTier.A);
        assertThat(ContentTiers.tierOf("DELIVERY")).isEmpty();
        assertThat(ContentTier.C.lockMessage()).isEqualTo("1차 메인 완료 후 C급 해금");
        assertThat(ContentTier.B.lockMessage()).isEqualTo("2차 메인 완료 후 B급 해금");
        assertThat(ContentTier.A.lockMessage()).isEqualTo("3차 메인 완료 후 A급 해금");
    }

    @Test
    void tiersOpenWhenTheirActIsFinished() {
        // R7: C급은 처음부터 열림
        assertThat(ContentTiers.actCompleted(ContentTier.C, 1, "ACTIVE")).isTrue();
        assertThat(ContentTiers.actCompleted(ContentTier.C, 2, "PAUSED")).isTrue();
        assertThat(ContentTiers.playable("stairs", 1, "ARRIVE_GWANGHWAMUN", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("FISHING", 1, "MEET_KIMSSAFY", "PAUSED", false)).isTrue();
        assertThat(ContentTiers.actCompleted(ContentTier.B, 4, "ACTIVE")).isFalse();
        assertThat(ContentTiers.actCompleted(ContentTier.B, 5, "PAUSED")).isTrue();
        assertThat(ContentTiers.actCompleted(ContentTier.A, 6, "ACTIVE")).isFalse();
        assertThat(ContentTiers.actCompleted(ContentTier.A, 6, "COMPLETED")).isTrue();
        assertThat(ContentTiers.currentAct(2, "ACTIVE")).isEqualTo(1);
        assertThat(ContentTiers.currentAct(3, "ACTIVE")).isEqualTo(2);
        assertThat(ContentTiers.currentAct(6, "COMPLETED")).isEqualTo(3);
    }

    @Test
    void theCurrentMissionOpensOnlyTheContentItRequires() {
        assertThat(ContentTiers.playable("fruit", 2, "TRY_MINIGAME", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("soccer", 2, "TRY_MINIGAME", "ACTIVE", false)).isFalse();
        assertThat(ContentTiers.playable("duckboat", 2, "TRY_FISHING", "ACTIVE", false)).isFalse();
        assertThat(ContentTiers.playable("FISHING", 2, "TRY_FISHING", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("FARMING", 2, "TRY_FARMING", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("FARMING", 2, "FARM_HARVEST", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("FARMING", 2, "SELL_AT_BOOTH", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("FARMING", 3, "FARM_HARVEST", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("FARMING", 3, "SELL_AT_BOOTH", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("RACING", 3, "COMPLETE_FIRST_RACE", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("RACING", 4, "BUY_FIRST_HOME", "ACTIVE", false)).isFalse();
        // 멈춘 스토리의 임무는 잠긴 콘텐츠를 열지 않는다.
        assertThat(ContentTiers.playable("FARMING", 2, "TRY_FARMING", "PAUSED", false)).isFalse();
        assertThat(ContentTiers.missionContent(2, "TRY_MINIGAME", "PAUSED")).isEmpty();
        assertThat(ContentTiers.playable("battleroyale", 1, "ARRIVE_GWANGHWAMUN", "ACTIVE", true)).isTrue();
        assertThat(ContentTiers.playable("DELIVERY", 1, "ARRIVE_GWANGHWAMUN", "ACTIVE", false)).isTrue();
    }

    @Test
    void newV2StepsOpenTheirContentOnlyInTheirChapter() {
        assertThat(ContentTiers.playable("duckboat", 4, "TRY_TEAM_SPORT", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("duckboatmulti", 4, "TRY_TEAM_SPORT", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("soccer", 4, "TRY_TEAM_SPORT", "ACTIVE", false)).isFalse();
        assertThat(ContentTiers.missionContent(2, "TRY_MINIGAME", "ACTIVE")).contains("fruit", "kpop").doesNotContain("soccer");
        assertThat(ContentTiers.missionContent(4, "UNKNOWN_STEP", "ACTIVE")).isEmpty();
    }

    @Test
    void onlyLockedSoloTicketGamesSupportTheDailyTaste() {
        assertThat(ContentTiers.TASTE_CONTENT).containsExactlyInAnyOrder("soccer", "duckboat");
        assertThat(ContentTiers.tasteable("soccer")).isTrue();
        // C급은 처음부터 열림 · 멀티 방 · 카트 방 · 레이싱 · 농사 · 카지노 · 협동 공사 · 서바이벌은 맛보기 없음 (잠기면 잠김)
        for (String code : new String[] {"fruit", "kart", "soccermulti", "duckboatmulti", "RACING", "FARMING", "CASINO", "COOP_BUILD", "construction", "battleroyale", "survival", "survivalcoop", null})
            assertThat(ContentTiers.tasteable(code)).as(String.valueOf(code)).isFalse();
    }

    @Test
    void theTasteDayTurnsAtFiveAmKoreaTime() {
        assertThat(DailyGameRewardCap.dayOf(Instant.parse("2026-10-29T19:59:59Z"))).isEqualTo(LocalDate.of(2026, 10, 29)); // 30일 04:59 KST
        assertThat(DailyGameRewardCap.dayOf(Instant.parse("2026-10-29T20:00:00Z"))).isEqualTo(LocalDate.of(2026, 10, 30)); // 30일 05:00 KST
        assertThat(DailyGameRewardCap.dayOf(Instant.parse("2026-10-30T03:00:00Z"))).isEqualTo(LocalDate.of(2026, 10, 30));
    }
}
