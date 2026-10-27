package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.FakeIslandPositions;

@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.context.annotation.Import(FakeIslandPositions.Config.class)
class MainStorySixPhasePostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired StoryProgressionService progression;
    @Autowired FakeIslandPositions positions;
    private UUID playerId;

    @BeforeEach
    void createPlayer() {
        UUID accountId = UUID.randomUUID();
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                playerId, accountId, "story" + playerId.toString().substring(0, 6));
        story.enrollNewAccount(playerId);
    }

    @Test
    void exposesAllSixPhasesAndProgressiveUnlocks() {
        var first = story.get(playerId);
        assertThat(first.phases()).extracting(MainStoryDtos.Phase::title)
                .containsExactly("서울 상경", "먹고살기", "첫 자동차", "서울 정착", "창작자 성장", "마지막 보물");
        assertThat(first.phases()).extracting(MainStoryDtos.Phase::status)
                .containsExactly("ACTIVE", "LOCKED", "LOCKED", "LOCKED", "LOCKED", "LOCKED");
        assertThat(first.unlockedContent()).contains("MAIN_STORY", "KIMSSAFY", "MAP")
                .doesNotContain("RACING", "PROPERTY", "AI_CREATION", "SECRET_STUDIO");

        jdbc.update("UPDATE main_story_progress SET current_chapter=5,current_step='CREATE_2D_DESIGN' WHERE player_id=?", playerId);
        var fifth = story.get(playerId);
        assertThat(fifth.unlockedContent()).contains("RACING", "PROPERTY", "AI_CREATION")
                .doesNotContain("CLUE_HUNT", "SECRET_STUDIO");
    }

    @Test
    void kimssafyStartsTheStoryBeforeTheFirstWorldPositionIsSaved() {
        progression.metKimssafy(playerId);

        var started = story.get(playerId);
        assertThat(started.currentStep()).isEqualTo("TOUR_GWANGHWAMUN");
        assertThat(started.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("MEET_KIMSSAFY");
    }

    @Test
    void phaseOneRequiresSixTasksAndKimssafyCheckpointsBeforeReward() {
        progression.talkedToKimssafy(playerId);
        progression.talkedToKimssafy(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TOUR_GWANGHWAMUN");

        positions.put(playerId, 10, -3);
        progression.completedGwanghwamunTour(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("RETURN_AFTER_TOUR");
        progression.talkedToKimssafy(playerId);
        progression.openedMap(playerId);
        progression.talkedToKimssafy(playerId);
        progression.talkedToLocalNpc(playerId);
        progression.talkedToKimssafy(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("DISCOVER_FIRST_PLACE");

        jdbc.update("""
                INSERT INTO player_place_discoveries(player_id,place_code,discovery_source)
                VALUES (?,'gyeongbok','VISIT') ON CONFLICT DO NOTHING
                """, playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("RETURN_WITH_DISCOVERY");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_treasures WHERE player_id=?", Integer.class, playerId)).isZero();

        progression.talkedToKimssafy(playerId);
        var secondPhase = story.get(playerId);
        assertThat(secondPhase.currentChapter()).isEqualTo(2);
        assertThat(secondPhase.currentStep()).isEqualTo("EARN_FIRST_BELL");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_treasures WHERE player_id=?", Integer.class, playerId)).isOne();
        assertThat(secondPhase.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("MEET_KIMSSAFY", "TOUR_GWANGHWAMUN", "OPEN_MAP", "TALK_TO_LOCAL",
                        "DISCOVER_FIRST_PLACE", "REPORT_FIRST_DISCOVERY");
    }

    @Test
    void existingAccountIsEnrolledWithoutChangingItsWallet() {
        UUID accountId = UUID.randomUUID();
        UUID existingPlayer = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,777)",
                existingPlayer, accountId, "legacy" + existingPlayer.toString().substring(0, 6));

        var snapshot = story.get(existingPlayer);

        assertThat(snapshot.enrolled()).isTrue();
        assertThat(snapshot.currentStep()).isEqualTo("ARRIVE_GWANGHWAMUN");
        assertThat(snapshot.enrollmentType()).isEqualTo("OPT_IN");
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, existingPlayer)).isEqualTo(777);
    }

    @Test
    void everyMainMapLandmarkCanBeDiscovered() {
        Integer count = jdbc.queryForObject("SELECT count(*) FROM story_discoverable_places", Integer.class);
        assertThat(count).isGreaterThanOrEqualTo(50);
    }

    @Test
    void reconciliationQueriesForLaterPhasesRunAgainstPostgres() {
        for (int chapter : new int[] { 4, 5, 6 }) {
            jdbc.update("UPDATE main_story_progress SET current_chapter=?,current_step=? WHERE player_id=?",
                    chapter, chapter == 4 ? "BUY_FIRST_HOME" : chapter == 5 ? "CREATE_2D_DESIGN" : "COMBINE_CLUES", playerId);
            assertThat(story.get(playerId).currentChapter()).isEqualTo(chapter);
        }
    }
}
