package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.minigame.MinigameService;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 콘텐츠 등급 잠금: 서버 미니게임 티켓 거절 · 임무 예외 · 기존 계정 유지 · 스냅샷 표시 (게이트 켬). */
@SpringBootTest(properties = "app.story.features.content-tier-gates=true")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class ContentTierGatePostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired MinigameService minigames;
    private UUID playerId;

    @BeforeEach
    void createPlayer() {
        UUID accountId = UUID.randomUUID();
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                playerId, accountId, "tier" + playerId.toString().substring(0, 6));
        story.enrollNewAccount(playerId);
    }

    @Test
    void lockedTierIsRejectedWithTheExactUnlockCondition() {
        assertThatThrownBy(() -> minigames.start(playerId, "fruit"))
                .isInstanceOf(ApiV1Exception.class).hasMessageContaining("1차 메인 완료 후 C급 해금");

        var snapshot = story.get(playerId);
        assertThat(snapshot.contentTierGates()).isTrue();
        assertThat(snapshot.act()).isEqualTo(1);
        assertThat(snapshot.contentTiers().get("C").unlocked()).isFalse();
        assertThat(snapshot.contentTiers().get("C").lockMessage()).isEqualTo("1차 메인 완료 후 C급 해금");
        assertThat(snapshot.missionContent()).isEmpty();
    }

    @Test
    void theMinigameMissionOpensOneCTierRunButNotBTier() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=2,current_step='TRY_MINIGAME' WHERE player_id=?", playerId);

        assertThat(minigames.start(playerId, "fruit").gameId()).isEqualTo("fruit");
        assertThatThrownBy(() -> minigames.start(playerId, "soccer"))
                .isInstanceOf(ApiV1Exception.class).hasMessageContaining("2차 메인 완료 후 B급 해금");
        assertThat(story.get(playerId).missionContent()).contains("fruit").doesNotContain("soccer");
    }

    @Test
    void finishingTheFirstActUnlocksEveryCTierGame() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='WALKING_CHALLENGE' WHERE player_id=?", playerId);

        assertThat(minigames.start(playerId, "stairs").gameId()).isEqualTo("stairs");
        var snapshot = story.get(playerId);
        assertThat(snapshot.act()).isEqualTo(2);
        assertThat(snapshot.contentTiers().get("C").unlocked()).isTrue();
        assertThat(snapshot.contentTiers().get("B").unlocked()).isFalse();
    }

    @Test
    void accountsFromBeforeTheMainStoryKeepEveryTier() {
        jdbc.update("UPDATE players SET created_at=TIMESTAMPTZ '2026-10-01 00:00:00+00' WHERE id=?", playerId);

        assertThat(minigames.start(playerId, "soccer").gameId()).isEqualTo("soccer");
        assertThat(story.get(playerId).contentTiers().values()).allSatisfy(tier -> assertThat(tier.unlocked()).isTrue());
    }
}
