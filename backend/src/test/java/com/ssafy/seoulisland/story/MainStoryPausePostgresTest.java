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
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 김싸피 '나중에 진행할게' → PAUSED, 다시 말 걸면 멈춘 차수 · 단계부터 재개. */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class MainStoryPausePostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired StoryProgressionService progression;
    private UUID playerId;

    @BeforeEach
    void createPlayer() {
        UUID accountId = UUID.randomUUID();
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                playerId, accountId, "pause" + playerId.toString().substring(0, 6));
        story.enrollNewAccount(playerId);
    }

    @Test
    void pauseKeepsTheStepAndResumeContinuesFromIt() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='TRY_MINIGAME' WHERE player_id=?", playerId);

        var paused = story.pause(playerId);
        assertThat(paused.status()).isEqualTo("PAUSED");
        assertThat(paused.currentChapter()).isEqualTo(3);
        assertThat(paused.currentStep()).isEqualTo("TRY_MINIGAME");
        // 멈춘 임무로는 잠긴 콘텐츠를 열지 않는다.
        assertThat(paused.missionContent()).isEmpty();
        // 재접속(새 조회)에도 멈춤이 유지된다.
        assertThat(story.get(playerId).status()).isEqualTo("PAUSED");
        // 다시 멈춰도 그대로 (멱등).
        assertThat(story.pause(playerId).status()).isEqualTo("PAUSED");

        var resumed = story.resume(playerId);
        assertThat(resumed.status()).isEqualTo("ACTIVE");
        assertThat(resumed.currentChapter()).isEqualTo(3);
        assertThat(resumed.currentStep()).isEqualTo("TRY_MINIGAME");
        assertThat(resumed.missionContent()).contains("fruit");
        assertThat(story.resume(playerId).status()).isEqualTo("ACTIVE");
    }

    @Test
    void reconcileAndStoryEventsDoNothingWhilePaused() {
        jdbc.update("UPDATE main_story_progress SET current_step='LEARN_CONTROLS' WHERE player_id=?", playerId);
        story.pause(playerId);

        progression.reconcile(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("LEARN_CONTROLS");
        assertThatThrownBy(() -> progression.talkedToKimssafy(playerId)).isInstanceOf(ApiV1Exception.class);

        // 재개하면 미뤄 둔 정리가 그대로 이어진다.
        assertThat(story.resume(playerId).currentStep()).isEqualTo("TOUR_GWANGHWAMUN");
    }

    @Test
    void alreadyUnlockedContentStaysOpenWhilePaused() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='WALKING_CHALLENGE' WHERE player_id=?", playerId);

        var paused = story.pause(playerId);
        assertThat(paused.act()).isEqualTo(2);
        assertThat(paused.contentTiers().get("C").unlocked()).isTrue();
        assertThat(paused.unlockedContent()).contains("MINIGAMES", "FISHING");
    }

    @Test
    void aCompletedStoryCannotBePaused() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=6,current_step='COMPLETED',status='COMPLETED',completed_at=now() WHERE player_id=?", playerId);

        assertThatThrownBy(() -> story.pause(playerId))
                .isInstanceOf(ApiV1Exception.class).hasMessageContaining("이미 완료한");
        assertThat(story.resume(playerId).status()).isEqualTo("COMPLETED");
    }
}
