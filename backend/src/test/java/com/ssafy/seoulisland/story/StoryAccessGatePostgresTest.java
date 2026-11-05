package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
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
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.racing.league.RacingRewardService;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 메인 스토리 이동 · 차고 잠금: 차고는 2단계, 자동 이동은 첫 자동차를 마친 3단계부터. */
@SpringBootTest(properties = "app.story.garage-gate=true")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class StoryAccessGatePostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired StoryAccessGate gate;
    @Autowired RacingRewardService racingRewards;
    private UUID playerId;

    @BeforeEach
    void createPlayer() {
        playerId = newPlayer();
        story.enrollNewAccount(playerId);
    }

    private UUID newPlayer() {
        UUID accountId = UUID.randomUUID();
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                id, accountId, "gate" + id.toString().substring(0, 6));
        return id;
    }

    private void moveTo(int chapter, String step) {
        jdbc.update("UPDATE main_story_progress SET current_chapter=?,current_step=? WHERE player_id=?", chapter, step, playerId);
    }

    @Test
    void newPlayerHasAutoMoveButNoGarage() {
        assertThatThrownBy(() -> gate.requireGarage(playerId))
                .isInstanceOfSatisfying(ApiV1Exception.class, e -> {
                    assertThat(e.code()).isEqualTo(ErrorCode.INVALID_STATE_TRANSITION);
                    assertThat(e.details()).containsEntry("reason", "STORY_GARAGE_LOCKED");
                })
                .hasMessageContaining("서울 상경");
        // 자동 이동은 지도 기능이라 처음부터 열림 (2026-11-05)
        assertThat(story.get(playerId).unlockedContent()).contains(StoryAccessGate.AUTO_MOVE).doesNotContain(StoryAccessGate.GARAGE);
    }

    @Test
    void finishingTheFirstStageOpensGarage() {
        // 2단계 첫 자동차: 1단계를 마치면(면허 단계부터) 차고가 열린다
        moveTo(2, "GET_DRIVING_LICENSE"); // 면허가 없으면 CREATE_STARTER_VEHICLE 은 reconcile 이 면허 단계로 돌려보낸다
        assertThatCode(() -> gate.requireGarage(playerId)).doesNotThrowAnyException();
        assertThat(story.get(playerId).unlockedContent()).contains(StoryAccessGate.GARAGE, StoryAccessGate.AUTO_MOVE);
    }

    @Test
    void laterChaptersKeepGarageAndAutoMove() {
        moveTo(3, "RIDE_TO_BORI");
        assertThatCode(() -> gate.requireGarage(playerId)).doesNotThrowAnyException();
        assertThat(story.get(playerId).unlockedContent()).contains(StoryAccessGate.GARAGE, StoryAccessGate.AUTO_MOVE);
    }

    @Test
    void anAdminGrantedF1OpensTheGarageImmediately() {
        assertThatThrownBy(() -> gate.requireGarage(playerId)).isInstanceOf(ApiV1Exception.class);
        assertThat(racingRewards.grantOperatorF1(playerId)).isTrue();
        assertThatCode(() -> gate.requireGarage(playerId)).doesNotThrowAnyException();
        assertThat(story.get(playerId).unlockedContent()).contains(StoryAccessGate.GARAGE);
    }

    @Test
    void accountsFromBeforeTheMainStoryKeepTheirGarage() {
        jdbc.update("UPDATE players SET created_at=TIMESTAMPTZ '2026-10-01 00:00:00+00' WHERE id=?", playerId);
        assertThatCode(() -> gate.requireGarage(playerId)).doesNotThrowAnyException();
        assertThat(story.get(playerId).unlockedContent()).contains(StoryAccessGate.GARAGE, StoryAccessGate.AUTO_MOVE);
    }

    @Test
    void playersOutsideTheMainStoryKeepTheOldBehavior() {
        UUID outsider = newPlayer();
        assertThatCode(() -> gate.requireGarage(outsider)).doesNotThrowAnyException();
    }
}
