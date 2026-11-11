package com.ssafy.seoulisland.minigame;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.game.GameCatalog;

class MinigameScoreRulesTest {
    @Test void every_solo_game_accepts_zero_and_its_cap_but_rejects_negative_and_excess_scores() {
        for (var game : GameCatalog.all().values()) {
            if (!game.solo()) {
                assertThat(MinigameScoreRules.valid(game,0)).as(game.id()).isFalse();
                continue;
            }
            assertThat(MinigameScoreRules.valid(game,0)).as(game.id()).isTrue();
            assertThat(MinigameScoreRules.valid(game,game.scoreCap())).as(game.id()).isTrue();
            assertThat(MinigameScoreRules.valid(game,-1)).as(game.id()).isFalse();
            assertThat(MinigameScoreRules.valid(game,game.scoreCap()+1)).as(game.id()).isFalse();
        }
    }
}
