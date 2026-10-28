package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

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
        assertThat(ContentTiers.actCompleted(ContentTier.C, 2, "ACTIVE")).isFalse();
        assertThat(ContentTiers.actCompleted(ContentTier.C, 3, "ACTIVE")).isTrue();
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
        assertThat(ContentTiers.playable("fruit", 2, "TRY_FISHING", "ACTIVE", false)).isFalse();
        assertThat(ContentTiers.playable("FISHING", 2, "TRY_FISHING", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("FARMING", 2, "TRY_FARMING", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("RACING", 3, "COMPLETE_FIRST_RACE", "ACTIVE", false)).isTrue();
        assertThat(ContentTiers.playable("RACING", 4, "BUY_FIRST_HOME", "ACTIVE", false)).isFalse();
        // 멈춘 스토리의 임무는 잠긴 콘텐츠를 열지 않는다.
        assertThat(ContentTiers.playable("fruit", 2, "TRY_MINIGAME", "PAUSED", false)).isFalse();
        assertThat(ContentTiers.playable("battleroyale", 1, "ARRIVE_GWANGHWAMUN", "ACTIVE", true)).isTrue();
        assertThat(ContentTiers.playable("DELIVERY", 1, "ARRIVE_GWANGHWAMUN", "ACTIVE", false)).isTrue();
    }
}
