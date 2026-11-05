package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.minigame.MinigameDtos.SubmitRequest;
import com.ssafy.seoulisland.minigame.MinigameService;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 콘텐츠 등급 잠금: C급 처음부터 열림 · 서버 미니게임 티켓 거절 · 임무 예외 · 하루 1판 맛보기 · 기존 계정 유지 · 스냅샷 표시 (게이트 켬). */
@SpringBootTest(properties = "app.story.features.content-tier-gates=true")
@Tag("postgres")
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
    void cTierIsOpenFromTheStartAndBTierIsRejectedWithTheExactUnlockCondition() {
        assertThat(minigames.start(playerId, "fruit").gameId()).isEqualTo("fruit");
        assertThatThrownBy(() -> minigames.start(playerId, "soccer"))
                .isInstanceOf(ApiV1Exception.class).hasMessageContaining("2차 메인 완료 후 B급 해금");

        var snapshot = story.get(playerId);
        assertThat(snapshot.contentTierGates()).isTrue();
        assertThat(snapshot.act()).isEqualTo(1);
        assertThat(snapshot.contentTiers().get("C").unlocked()).isTrue();
        assertThat(snapshot.contentTiers().get("B").unlocked()).isFalse();
        assertThat(snapshot.missionContent()).isEmpty();
        assertThat(snapshot.tasteContent()).containsExactlyInAnyOrder("soccer", "duckboat");
        assertThat(snapshot.tastedToday()).isEmpty();
    }

    @Test
    void theMinigameMissionStillOpensCButNotBTier() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='TRY_MINIGAME' WHERE player_id=?", playerId);

        assertThat(minigames.start(playerId, "fruit").gameId()).isEqualTo("fruit");
        assertThatThrownBy(() -> minigames.start(playerId, "soccer"))
                .isInstanceOf(ApiV1Exception.class).hasMessageContaining("2차 메인 완료 후 B급 해금");
        assertThat(story.get(playerId).missionContent()).contains("fruit").doesNotContain("soccer");
    }

    @Test
    void chapterFourNoLongerOpensDuckboatAsAMission() {
        // 4장 오리배 단계는 집 꾸미기로 바뀌었다: 오리배는 B급 해금(2막 완료) 전엔 맛보기로만 한 판
        jdbc.update("UPDATE main_story_progress SET current_chapter=4,current_step='DECORATE_FIRST_HOME' WHERE player_id=?", playerId);

        assertThat(story.get(playerId).missionContent()).doesNotContain("duckboat", "duckboatmulti");
        var ticket = minigames.start(playerId, "duckboat", null, true);
        assertThat(ticket.taste()).isTrue();
    }

    @Test
    void finishingTheSecondActUnlocksEveryBTierGame() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=5,current_step='CREATE_2D_DESIGN' WHERE player_id=?", playerId);

        var ticket = minigames.start(playerId, "soccer", null, true);
        assertThat(ticket.taste()).isFalse(); // 열린 게임은 맛보기를 원해도 보통 판
        var snapshot = story.get(playerId);
        assertThat(snapshot.act()).isEqualTo(3);
        assertThat(snapshot.contentTiers().get("B").unlocked()).isTrue();
        assertThat(snapshot.contentTiers().get("A").unlocked()).isFalse();
    }

    @Test
    void aLockedBTierGameCanBeTastedOncePerDay() {
        var ticket = minigames.start(playerId, "soccer", null, true);
        assertThat(ticket.taste()).isTrue();
        assertThat(story.get(playerId).tastedToday()).containsExactly("soccer");

        // 같은 날 두 번째 맛보기는 거절, 다른 게임(오리배)은 따로 한 판
        assertThatThrownBy(() -> minigames.start(playerId, "soccer", null, true))
                .isInstanceOf(ApiV1Exception.class).hasMessageContaining("오늘 맛보기는 끝");
        assertThat(minigames.start(playerId, "duckboat", null, true).taste()).isTrue();
        // 맛보기 없이 그냥 들어가려 하면 해금 조건
        assertThatThrownBy(() -> minigames.start(playerId, "soccer"))
                .isInstanceOf(ApiV1Exception.class).hasMessageContaining("2차 메인 완료 후 B급 해금");

        // 다음 날 (오전 5시 경계를 넘김) → 다시 한 판
        jdbc.update("UPDATE content_taste_uses SET taste_day=taste_day-1 WHERE player_id=?", playerId);
        assertThat(story.get(playerId).tastedToday()).isEmpty();
        assertThat(minigames.start(playerId, "soccer", null, true).taste()).isTrue();
    }

    @Test
    void contentWithoutTasteSupportStaysLocked() {
        // 카트 · 멀티 방은 섬 미니게임 티켓이 아니라 맛보기도 없다 (A급 서바이벌도 마찬가지)
        assertThatThrownBy(() -> minigames.start(playerId, "kart", null, true)).isInstanceOf(ApiV1Exception.class);
        assertThat(ContentTiers.tasteable("RACING")).isFalse();
    }

    @Test
    void aTasteRunPaysNothingAndIsNotRanked() {
        var ticket = minigames.start(playerId, "soccer", null, true);
        jdbc.update("UPDATE minigame_runs SET started_at=now()-interval '100 seconds' WHERE id=?", ticket.ticketId());

        var result = minigames.submit(playerId, "soccer", new SubmitRequest(ticket.ticketId(), 500, 999));
        assertThat(result.accepted()).isTrue();
        assertThat(result.reason()).isEqualTo("taste");
        assertThat(result.coins()).isZero();
        assertThat(result.newBest()).isFalse();
        assertThat(result.best()).isZero();
        assertThat(result.coinBalance()).isZero();
        assertThat(jdbc.queryForObject("SELECT status FROM minigame_runs WHERE id=?", String.class, ticket.ticketId())).isEqualTo("TASTE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='GAME_REWARD'", Integer.class, playerId)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_game_xp WHERE player_id=?", Integer.class, playerId)).isZero();
        assertThat(minigames.ranking("soccer", 50, playerId).me()).isNull();
        // 같은 판을 다시 보내도 맛보기 결과 그대로
        assertThat(minigames.submit(playerId, "soccer", new SubmitRequest(ticket.ticketId(), 500, null)).reason()).isEqualTo("taste");
        // 티켓 없는 옛 제출로 잠긴 게임 점수를 남기지 못한다
        var legacy = minigames.submit(playerId, "soccer", new SubmitRequest(null, 700, null));
        assertThat(legacy.accepted()).isFalse();
        assertThat(legacy.reason()).isEqualTo("locked");
    }

    @Test
    void accountsFromBeforeTheMainStoryKeepEveryTier() {
        jdbc.update("UPDATE players SET created_at=TIMESTAMPTZ '2026-10-01 00:00:00+00' WHERE id=?", playerId);

        assertThat(minigames.start(playerId, "soccer").gameId()).isEqualTo("soccer");
        assertThat(story.get(playerId).contentTiers().values()).allSatisfy(tier -> assertThat(tier.unlocked()).isTrue());
    }
}
