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
    @Autowired PlaceDiscoveryService discoveries;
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
        assertThat(secondPhase.currentStep()).isEqualTo("TRY_DELIVERY");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_treasures WHERE player_id=?", Integer.class, playerId)).isOne();
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId)).isEqualTo(1_000);
        assertThat(secondPhase.coinBalance()).isEqualTo(1_000);
        assertThat(secondPhase.claimedRewards()).extracting(MainStoryDtos.Reward::code)
                .contains("SEOUL_ARRIVAL_BONUS", "SEOUL_TREASURE_1");
        assertThat(secondPhase.claimedRewards()).filteredOn(r -> "SEOUL_ARRIVAL_BONUS".equals(r.code()))
                .extracting(MainStoryDtos.Reward::amount).containsExactly(1_000L);
        assertThat(secondPhase.pendingCompletionChapters()).containsExactly(1);
        var acknowledged = story.acknowledgeCompletion(playerId, 1);
        assertThat(acknowledged.pendingCompletionChapters()).isEmpty();
        assertThat(story.get(playerId).pendingCompletionChapters()).isEmpty();
        progression.talkedToKimssafy(playerId);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId)).isEqualTo(1_000);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='SEOUL_ARRIVAL_BONUS'", Integer.class, playerId)).isOne();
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

    // Value: protects=server-authoritative exploration uses floor cells and idempotent storage; fails_when=negative coordinates truncate or duplicate rows are inserted; why_new=no prior test covers exploration persistence; seam=none; no_claim=HTTP serialization (service integration only)
    @Test
    void exploredMapCellsAreStoredAndReturnedAcrossRequests() {
        positions.put(playerId, -13, 37);

        assertThat(discoveries.exploreCurrentArea(playerId)).isEqualTo(new PlaceDiscoveryService.ExploredCell(-2, 3));
        assertThat(discoveries.exploreCurrentArea(playerId)).isEqualTo(new PlaceDiscoveryService.ExploredCell(-2, 3));
        assertThat(discoveries.list(playerId).exploredCells()).containsExactly(new PlaceDiscoveryService.ExploredCell(-2, 3));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_map_exploration_cells WHERE player_id=?", Integer.class, playerId)).isOne();
    }

    // Value: protects=clients cannot reveal arbitrary map cells without an outdoor position; fails_when=the authoritative-position guard is removed; why_new=the persistence test supplies a valid position only; seam=none; no_claim=controller error payload shape (service integration only)
    @Test
    void mapExplorationRequiresAnOutdoorServerPosition() {
        assertThatThrownBy(() -> discoveries.exploreCurrentArea(playerId))
                .isInstanceOf(com.ssafy.seoulisland.global.error.ApiV1Exception.class)
                .hasMessageContaining("서울섬 밖");

        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_map_exploration_cells WHERE player_id=?", Integer.class, playerId)).isZero();
    }

    // Value: protects=map exploration cannot be banked before main-story enrollment; fails_when=the player-level restriction is removed; why_new=other exploration tests use an enrolled player; seam=none; no_claim=controller error payload shape (service integration only)
    @Test
    void mapExplorationRequiresMainStoryEnrollment() {
        jdbc.update("DELETE FROM main_story_progress WHERE player_id=?", playerId);
        positions.put(playerId, 10, 10);

        assertThatThrownBy(() -> discoveries.exploreCurrentArea(playerId))
                .isInstanceOf(com.ssafy.seoulisland.global.error.ApiV1Exception.class)
                .hasMessageContaining("메인 스토리");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_map_exploration_cells WHERE player_id=?", Integer.class, playerId)).isZero();
    }

    @Test
    void phaseTwoRequiresAllFourLivelihoodsAndFundsTheFarmOnce() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=2,current_step='TRY_DELIVERY' WHERE player_id=?", playerId);

        UUID run = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO quest_runs(id,player_id,quest_definition_id,attempt_no,status,current_count,target_count,reward_coins_snapshot,content_version_id,claimed_at)
                SELECT ?,?,id,1,'CLAIMED',10,10,reward_coins,content_version_id,now()
                  FROM quest_definitions WHERE code='FRUIT_DELIVERY_001'
                """, run, playerId);
        reward("QUEST_REWARD", run, null, 100);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_MINIGAME");

        UUID gameOperation = operation("MINIGAME_RUN", "living-game");
        reward("GAME_REWARD", gameOperation, gameOperation, 30);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_FISHING");

        reward("FISH_SALE", UUID.randomUUID(), null, 10);
        var farm = story.get(playerId);
        assertThat(farm.currentStep()).isEqualTo("TRY_FARMING");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='FARM_STARTER_FUND'", Integer.class, playerId)).isOne();
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId)).isEqualTo(660);

        reward("FARM_CROP_SELL", UUID.randomUUID(), null, 45);
        var vehicle = story.get(playerId);
        assertThat(vehicle.currentChapter()).isEqualTo(3);
        assertThat(vehicle.currentStep()).isEqualTo("CREATE_FIRST_VEHICLE");
        assertThat(vehicle.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("TRY_DELIVERY", "TRY_MINIGAME", "TRY_FISHING", "TRY_FARMING", "EARN_FIRST_BELL");
        story.get(playerId);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='FARM_STARTER_FUND'", Integer.class, playerId)).isOne();
    }

    @Test
    void reconciliationQueriesForLaterPhasesRunAgainstPostgres() {
        for (int chapter : new int[] { 3, 4, 5, 6 }) {
            jdbc.update("UPDATE main_story_progress SET current_chapter=?,current_step=? WHERE player_id=?",
                    chapter, chapter == 3 ? "CREATE_FIRST_VEHICLE" : chapter == 4 ? "BUY_FIRST_HOME" : chapter == 5 ? "CREATE_2D_DESIGN" : "COMBINE_CLUES", playerId);
            assertThat(story.get(playerId).currentChapter()).isEqualTo(chapter);
        }
    }

    private UUID operation(String type, String key) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,?,?,repeat('0',64),'COMMITTED')",
                id, playerId, type, key);
        return id;
    }

    private void reward(String reason, UUID reasonId, UUID operation, long amount) {
        long balance = jdbc.queryForObject("UPDATE players SET coin_balance=coin_balance+? WHERE id=? RETURNING coin_balance", Long.class, amount, playerId);
        jdbc.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES (?,?,?,?,?,?,?)",
                UUID.randomUUID(), playerId, amount, balance, reason, reasonId, operation);
    }
}
