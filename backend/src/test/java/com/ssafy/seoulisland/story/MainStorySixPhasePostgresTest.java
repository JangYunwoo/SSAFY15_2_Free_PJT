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

import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.FakeIslandPositions;

@SpringBootTest(properties = "app.casino.enabled=true")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.context.annotation.Import(FakeIslandPositions.Config.class)
class MainStorySixPhasePostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired StoryProgressionService progression;
    @Autowired PlaceDiscoveryService discoveries;
    @Autowired FakeIslandPositions positions;
    @Autowired MailService mail;
    @Autowired StoryProfileService profiles;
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
        assertThat(started.currentStep()).isEqualTo("REUNION_TALK");
        assertThat(started.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("MEET_KIMSSAFY");
    }

    @Test
    void phaseOneRunsWithoutRoundTripsAndFinishesWithAPhoneReport() {
        progression.talkedToKimssafy(playerId);
        progression.talkedToKimssafy(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("REUNION_TALK");
        profiles.reunion(playerId, new StoryProfileService.ReunionRequest(null, "SECRET_BASE", null, false));
        assertThat(story.get(playerId).currentStep()).isEqualTo("TOUR_GWANGHWAMUN");

        positions.put(playerId, 0.5, -7.2);
        progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_START");
        positions.put(playerId, -7.2, -15);
        progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_WEST");
        positions.put(playerId, 0.5, -23.2);
        progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_NORTH");
        positions.put(playerId, 7.8, -15);
        progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_EAST");
        positions.put(playerId, 0.5, -7.2);
        progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_FINISH");
        assertThat(story.get(playerId).currentStep()).isEqualTo("OPEN_MAP");
        progression.openedMap(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TALK_TO_LOCAL");
        progression.talkedToLocalNpc(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("FIRST_DOODLE");
        assertThatThrownBy(() -> progression.completedFirstDoodle(playerId, "not-a-png"))
                .isInstanceOf(ApiV1Exception.class).hasMessageContaining("PNG");
        String doodle = "data:image/png;base64,iVBORw0KGgo=";
        progression.completedFirstDoodle(playerId, doodle);
        assertThat(story.get(playerId).currentStep()).isEqualTo("SUBWAY_RIDE");
        progression.completedSubwayRide(playerId, "cityhall", "gangnam");
        assertThat(story.get(playerId).currentStep()).isEqualTo("SUBWAY_RIDE");
        progression.completedSubwayRide(playerId, "cityhall", "hongdae");
        progression.completedSubwayRide(playerId, "cityhall", "hongdae");
        assertThat(story.get(playerId).currentStep()).isEqualTo("DISCOVER_FIRST_PLACE");
        // 진행 중인 과제에서 김싸피에게 말을 걸어도 단계를 건너뛰지 않는다.
        progression.talkedToKimssafy(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("DISCOVER_FIRST_PLACE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_treasures WHERE player_id=?", Integer.class, playerId)).isZero();

        jdbc.update("""
                INSERT INTO player_place_discoveries(player_id,place_code,discovery_source)
                VALUES (?,'gyeongbok','VISIT') ON CONFLICT DO NOTHING
                """, playerId);
        // 발견하자마자 김싸피에게 돌아가지 않고 폰 보고로 1장이 끝난다.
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
        assertThat(jdbc.queryForObject("""
                SELECT evidence_json->>'via' FROM main_story_step_completions WHERE player_id=? AND step_code='REPORT_FIRST_DISCOVERY'
                """, String.class, playerId)).isEqualTo("phone");
        assertThat(secondPhase.pendingCompletionChapters()).containsExactly(1);
        var acknowledged = story.acknowledgeCompletion(playerId, 1);
        assertThat(acknowledged.pendingCompletionChapters()).isEmpty();
        assertThat(story.get(playerId).pendingCompletionChapters()).isEmpty();
        progression.talkedToKimssafy(playerId);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId)).isEqualTo(1_000);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='SEOUL_ARRIVAL_BONUS'", Integer.class, playerId)).isOne();
        // 1장 스토리 냥은 정착 보상 1,000냥 하나뿐 (StoryCoinRewardLockTest 와 같은 합계 고정)
        assertThat(jdbc.queryForObject("SELECT COALESCE(sum(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type='MAIN_STORY_REWARD'", Long.class, playerId)).isEqualTo(1_000);
        assertThat(secondPhase.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("MEET_KIMSSAFY", "REUNION_TALK", "TOUR_GWANGHWAMUN", "OPEN_MAP", "TALK_TO_LOCAL",
                        "FIRST_DOODLE", "SUBWAY_RIDE", "DISCOVER_FIRST_PLACE", "REPORT_FIRST_DISCOVERY");
        assertThat(jdbc.queryForObject("""
                SELECT evidence_json->>'thumbnail' FROM main_story_step_completions WHERE player_id=? AND step_code='FIRST_DOODLE'
                """, String.class, playerId)).isEqualTo(doodle);
        assertThat(jdbc.queryForObject("""
                SELECT evidence_json->>'source' FROM main_story_step_completions WHERE player_id=? AND step_code='SUBWAY_RIDE'
                """, String.class, playerId)).isEqualTo("CLIENT_UI_EVENT");
    }

    @Test
    void gyeongbokLapRejectsSkippedOrRemoteCheckpoints() {
        progression.talkedToKimssafy(playerId);
        profiles.reunion(playerId, new StoryProfileService.ReunionRequest(null, "SECRET_BASE", null, false));

        positions.put(playerId, 0.5, -7.2);
        assertThatThrownBy(() -> progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_FINISH"))
                .hasMessageContaining("출발점");
        positions.put(playerId, 20, 20);
        assertThatThrownBy(() -> progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_START"))
                .hasMessageContaining("출발점");

        positions.put(playerId, 0.5, -7.2);
        progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_START");
        positions.put(playerId, 0.5, -23.2);
        assertThatThrownBy(() -> progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_NORTH"))
                .hasMessageContaining("서쪽");
        assertThat(story.get(playerId).currentStep()).isEqualTo("TOUR_GWANGHWAMUN");
    }

    // Value: protects=players parked on the removed chapter-1 round-trip steps keep progressing; fails_when=a RETURN_* step is left stranded or the arrival reward is paid twice; why_new=S1 removed RETURN_* transitions; seam=none; no_claim=client copy
    @Test
    void legacyRoundTripStepsMoveForwardOnReconcile() {
        progression.talkedToKimssafy(playerId);
        jdbc.update("UPDATE main_story_progress SET current_step='RETURN_AFTER_MAP' WHERE player_id=?", playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TALK_TO_LOCAL");

        jdbc.update("UPDATE main_story_progress SET current_step='RETURN_AFTER_TOUR' WHERE player_id=?", playerId);
        progression.talkedToKimssafy(playerId); // 옛 클라이언트가 김싸피에게 말을 걸어도 같은 이전
        assertThat(story.get(playerId).currentStep()).isEqualTo("OPEN_MAP");

        jdbc.update("UPDATE main_story_progress SET current_step='RETURN_AFTER_LOCAL' WHERE player_id=?", playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("DISCOVER_FIRST_PLACE");

        jdbc.update("UPDATE main_story_progress SET current_step='RETURN_WITH_DISCOVERY' WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code) VALUES (?,1,1,'DISCOVER_FIRST_PLACE')", playerId);
        progression.reconcile(playerId);
        progression.reconcile(playerId);
        var second = story.get(playerId);
        assertThat(second.currentChapter()).isEqualTo(2);
        assertThat(second.currentStep()).isEqualTo("TRY_DELIVERY");
        assertThat(second.pendingCompletionChapters()).containsExactly(1);
        assertThat(claims("SEOUL_ARRIVAL_BONUS")).isOne();
        assertThat(balance()).isEqualTo(1_000);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_treasures WHERE player_id=?", Integer.class, playerId)).isOne();
        progression.talkedToKimssafy(playerId);
        assertThat(balance()).isEqualTo(1_000);
    }

    @Test
    void insertedRelayStepsNeverMoveExistingPlayersBackward() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=1,current_step='DISCOVER_FIRST_PLACE' WHERE player_id=?", playerId);
        progression.reconcile(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("DISCOVER_FIRST_PLACE");

        jdbc.update("UPDATE main_story_progress SET current_chapter=2,current_step='TRY_MINIGAME' WHERE player_id=?", playerId);
        progression.reconcile(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_MINIGAME");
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
        // 2026-10-29 지도 정리로 은평한옥마을 · 서울역 · 스타벅스 팀버 DT 를 섬에서 빼 52 → 49
        // 올림픽공원을 섬에서 빼 49 → 48
        // 명동 부지를 지우고 관광안내소를 청계광장 '광장 안내소'로 옮겨 48 → 47
        // 북악 팔각정을 섬에서 빼 (야경은 남산타워 전망대로) 47 → 46
        assertThat(count).isGreaterThanOrEqualTo(46);
    }

    // Value: protects=ADMIN QA accounts can replay onboarding while retaining the unrestricted QA map; fails_when=admin story is force-completed or map QA access becomes restricted; why_new=QA progress must start at chapter one; seam=none; no_claim=admin console authorization
    @Test
    void adminCanReplayTheStoryWithAnUnrestrictedMap() {
        jdbc.update("UPDATE accounts SET role='ADMIN' WHERE id=(SELECT account_id FROM players WHERE id=?)", playerId);

        var snapshot = story.get(playerId);
        var map = discoveries.list(playerId);

        assertThat(snapshot.status()).isEqualTo("ACTIVE");
        assertThat(snapshot.currentChapter()).isEqualTo(1);
        assertThat(snapshot.currentStep()).isEqualTo("ARRIVE_GWANGHWAMUN");
        assertThat(snapshot.phases()).extracting(MainStoryDtos.Phase::status)
                .containsExactly("ACTIVE", "LOCKED", "LOCKED", "LOCKED", "LOCKED", "LOCKED");
        assertThat(snapshot.unlockedContent()).contains("RACING", "PROPERTY", "AI_CREATION", "SECRET_STUDIO", "DEMO_DAY");
        assertThat(map.restricted()).isFalse();
        assertThat(map.fogEnabled()).isFalse();
        assertThat(discoveries.canUseDestination(playerId, "namsan")).isTrue();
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
                .hasMessageContaining("동글스울 밖");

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
        assertThat(story.get(playerId).currentStep()).isEqualTo("MEET_YUNA");
        jdbc.update("""
                INSERT INTO player_place_discoveries(player_id,place_code,discovery_source)
                VALUES (?,'gangnamstn','VISIT') ON CONFLICT DO NOTHING
                """, playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_MINIGAME");

        // 카메라가 없는 게임은 MEDIAPIPE 로 적혀 있어도 인정하지 않는다
        UUID noCameraRun = acceptedMinigame("bug", "MEDIAPIPE");
        UUID noCameraOperation = operation("MINIGAME_RUN", "living-game-bug");
        reward("GAME_REWARD", noCameraRun, noCameraOperation, 30);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_MINIGAME");

        // 이미 해 본 카메라 게임은 키보드든 손 인식이든 다시 해도 미션이 아니다 (처음 해 보는 게임만)
        jdbc.update("INSERT INTO minigame_runs(id,player_id,game_id,seed,started_at,status,submitted_at,score,awarded_coins,input_mode) VALUES (?,?,'kpop',1,now()-interval '3 minutes','ACCEPTED',now()-interval '2 minutes',100,0,'MEDIAPIPE')",
                UUID.randomUUID(), playerId);
        UUID keyboardReplayRun = acceptedMinigame("kpop", "KEYBOARD");
        UUID keyboardReplayOperation = operation("MINIGAME_RUN", "living-game-keyboard-replay");
        reward("GAME_REWARD", keyboardReplayRun, keyboardReplayOperation, 30);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_MINIGAME");

        UUID replayRun = acceptedMinigame("kpop", "MEDIAPIPE");
        UUID replayOperation = operation("MINIGAME_RUN", "living-game-replay");
        reward("GAME_REWARD", replayRun, replayOperation, 30);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_MINIGAME");

        // 처음 해 보는 카메라 게임을 키보드로 끝내도 완료 — 입력 방식은 묻지 않는다 (다시 시작으로 닫힌 판은 '해 본 판'이 아님)
        jdbc.update("INSERT INTO minigame_runs(id,player_id,game_id,seed,started_at,status,input_mode) VALUES (?,?,'parade',1,now()-interval '2 minutes','ABANDONED','KEYBOARD')",
                UUID.randomUUID(), playerId);
        UUID keyboardRun = acceptedMinigame("parade", "KEYBOARD");
        UUID gameOperation = operation("MINIGAME_RUN", "living-game-keyboard");
        reward("GAME_REWARD", keyboardRun, gameOperation, 30);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_FISHING");
        assertThat(jdbc.queryForObject("SELECT evidence_json->>'verifiedBy' FROM main_story_step_completions WHERE player_id=? AND step_code='TRY_MINIGAME'",
                String.class, playerId)).isEqualTo("camera_game_reward");

        reward("FISH_SALE", UUID.randomUUID(), null, 10);
        var farm = story.get(playerId);
        assertThat(farm.currentStep()).isEqualTo("TRY_FARMING");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='FARM_STARTER_FUND'", Integer.class, playerId)).isOne();
        // 생활 정착 지원금은 메일함으로 온다 — 받기 전에는 지갑에 안 들어간다
        assertThat(balance()).isEqualTo(230);
        assertThat(farm.farmingStep()).isEqualTo("FUND");
        story.get(playerId);
        Long fundMail = jdbc.queryForObject("SELECT id FROM player_mail WHERE player_id=? AND kind='STORY_REWARD' AND attachment_coins=520 AND claimed_at IS NULL",
                Long.class, playerId);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id=? AND kind='STORY_REWARD'", Integer.class, playerId))
                .as("다시 조회해도 메일은 한 통").isOne();
        var claimed = mail.claim(playerId, fundMail);
        assertThat(claimed.get("coins")).isEqualTo(520L);
        assertThat(balance()).isEqualTo(750);
        assertThatThrownBy(() -> mail.claim(playerId, fundMail)).isInstanceOf(ApiProblem.class)
                .satisfies(e -> assertThat(((ApiProblem) e).code()).isEqualTo("MAIL_ALREADY_CLAIMED"));
        assertThat(balance()).as("두 번 받지 않음").isEqualTo(750);
        var afterClaim = story.get(playerId);
        assertThat(afterClaim.farmingStep()).as("다음은 부동산에서 텃밭 사기").isEqualTo("LAND");
        assertThat(afterClaim.missionContent()).contains("FARMING", "PROPERTY");
        assertThat(afterClaim.claimedRewards()).anySatisfy(reward -> {
            assertThat(reward.code()).isEqualTo("FARM_STARTER_FUND");
            assertThat(reward.amount()).isEqualTo(520);
        });

        UUID crop = jdbc.queryForObject("SELECT id FROM item_definitions ORDER BY code LIMIT 1", UUID.class);
        operation("FARM_WATER", "story-farm-water");
        var harvestMission = story.get(playerId);
        assertThat(harvestMission.currentChapter()).isEqualTo(2);
        assertThat(harvestMission.currentStep()).isEqualTo("FARM_HARVEST");
        assertThat(harvestMission.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("TRY_FARMING").doesNotContain("EARN_FIRST_BELL");

        UUID saleWithoutHarvest = operation("FARM_CROP_SELL", "story-farm-sale-without-harvest");
        itemTransaction(crop, -1, "FARM_CROP_SELL", saleWithoutHarvest, "-2 seconds");
        reward("FARM_CROP_SELL", saleWithoutHarvest, saleWithoutHarvest, 45);
        assertThat(story.get(playerId).currentStep()).isEqualTo("FARM_HARVEST");

        UUID harvest = operation("FARM_HARVEST", "story-farm-harvest");
        itemTransaction(crop, 1, "FARM_HARVEST", harvest, "1 second");
        assertThat(story.get(playerId).currentStep()).isEqualTo("SELL_AT_BOOTH");
        UUID earnedSale = operation("FARM_CROP_SELL", "story-farm-earned-sale");
        itemTransaction(crop, -1, "FARM_CROP_SELL", earnedSale, "2 seconds");
        reward("FARM_CROP_SELL", earnedSale, earnedSale, 45);
        var vehicle = story.get(playerId);
        assertThat(vehicle.currentChapter()).isEqualTo(3);
        assertThat(vehicle.currentStep()).isEqualTo("WALKING_CHALLENGE");
        assertThat(vehicle.farmingStep()).isNull();
        assertThat(vehicle.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("TRY_DELIVERY", "MEET_YUNA", "TRY_MINIGAME", "TRY_FISHING", "TRY_FARMING", "EARN_FIRST_BELL",
                        "FARM_HARVEST", "SELL_AT_BOOTH");
        story.get(playerId);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='FARM_STARTER_FUND'", Integer.class, playerId)).isOne();
        // 1차 메인 완료 보상 100냥은 차수 전환과 함께 한 번만
        assertThat(claims("ACT1_C_EXPERIENCE")).isOne();
        assertThat(balance()).isEqualTo(750 + 45 + 45 + 100); // 농장 지원금 후 750 + 수확 없는 판매 45 + 수확 후 판매 45 + 1차 완료 100
        assertThat(vehicle.claimedRewards()).anySatisfy(reward -> {
            assertThat(reward.code()).isEqualTo("ACT1_C_EXPERIENCE");
            assertThat(reward.amount()).isEqualTo(100);
        });
    }

    @Test
    void actCompletionRewardsArePaidOnceAcrossReplays() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=4,current_step='BUILD_NPC_AFFECTION' WHERE player_id=?", playerId);
        assertThat(story.get(playerId).currentChapter()).isEqualTo(4);
        assertThat(claims("ACT2_B_EXPERIENCE")).isZero();
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at) VALUES (?,1,4,'BUILD_NPC_AFFECTION',now()-interval '1 second')", playerId);

        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_TEAM_SPORT");
        assertThat(claims("ACT2_B_EXPERIENCE")).isZero();
        jdbc.update("""
                INSERT INTO minigame_runs(id,player_id,game_id,seed,started_at,status,submitted_at,score,awarded_coins,input_mode)
                VALUES (?,?, 'duckboat',1,now(),'ACCEPTED',now(),100,0,'KEYBOARD')
                """, UUID.randomUUID(), playerId);

        assertThat(story.get(playerId).currentChapter()).isEqualTo(5);
        story.get(playerId);
        progression.reconcile(playerId);
        assertThat(claims("ACT2_B_EXPERIENCE")).isOne();
        assertThat(claims("ACT1_C_EXPERIENCE")).isZero();
        assertThat(balance()).isEqualTo(300);

        jdbc.update("UPDATE main_story_progress SET current_chapter=6,current_step='CLUE_JAMSIL' WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code) VALUES (?,1,6,'COMBINE_CLUES')", playerId);
        for (String place : new String[] { "gwanghwamun", "namsan", "jamsil", "hongdae", "yeouido", "seongsu" }) {
            jdbc.update("INSERT INTO player_place_discoveries(player_id,place_code,discovery_source) VALUES (?,?,'VISIT') ON CONFLICT DO NOTHING", playerId, place);
        }
        assertThat(story.get(playerId).status()).isEqualTo("ACTIVE");
        progression.viewedRubberDuck(playerId);
        assertThat(story.get(playerId).status()).isEqualTo("COMPLETED");
        assertThat(story.get(playerId).completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("CLUE_JAMSIL", "EXPLORE_FINAL_LANDMARK", "UNLOCK_SECRET_STUDIO");
        story.get(playerId);
        progression.reconcile(playerId);
        assertThat(claims("ACT3_A_CORE_LOOP")).isOne();
        assertThat(balance()).isEqualTo(300 + 1_000);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='MAIN_STORY_REWARD'",
                Integer.class, playerId)).isEqualTo(2);
    }

    @Test
    void chapterSixEndsOnlyAfterViewingTheRubberDuck() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=6,current_step='COMBINE_CLUES' WHERE player_id=?", playerId);
        for (int chapter = 1; chapter <= 5; chapter++) {
            jdbc.update("INSERT INTO player_treasures(player_id,treasure_code,story_chapter) VALUES (?,?,?)",
                    playerId, "SEOUL_TREASURE_" + chapter, chapter);
        }

        progression.viewedRubberDuck(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("COMBINE_CLUES");

        progression.combineClues(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("CLUE_JAMSIL");
        assertThat(story.get(playerId).status()).isEqualTo("ACTIVE");

        progression.viewedRubberDuck(playerId);
        var completed = story.get(playerId);
        assertThat(completed.status()).isEqualTo("COMPLETED");
        assertThat(completed.currentStep()).isEqualTo("COMPLETED");
        assertThat(completed.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("COMBINE_CLUES", "CLUE_JAMSIL", "EXPLORE_FINAL_LANDMARK", "UNLOCK_SECRET_STUDIO");
        assertThat(claims("SEOUL_TREASURE_6")).isOne();
        assertThat(claims("ACT3_A_CORE_LOOP")).isOne();
    }

    @Test
    void teamSportRequiresANewDuckboatRunAndAcceptsABotRoomResult() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=4,current_step='BUILD_NPC_AFFECTION' WHERE player_id=?", playerId);
        jdbc.update("""
                INSERT INTO minigame_runs(id,player_id,game_id,seed,started_at,status,submitted_at,score,awarded_coins,input_mode)
                VALUES (?,?, 'duckboat',1,now()-interval '10 minutes','ACCEPTED',now()-interval '10 minutes',100,0,'KEYBOARD')
                """, UUID.randomUUID(), playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at) VALUES (?,1,4,'BUILD_NPC_AFFECTION',now()-interval '1 minute')", playerId);

        var mission = story.get(playerId);
        assertThat(mission.currentChapter()).isEqualTo(4);
        assertThat(mission.currentStep()).isEqualTo("TRY_TEAM_SPORT");

        UUID operation = operation("DUCKBOAT_ROOM", "story-duckboat-room");
        jdbc.update("""
                INSERT INTO duckboat_room_results(room_id,player_id,business_operation_id,rank,humans,finish_time,dnf,bot_finished,awarded_coins)
                VALUES (?,?,?,6,1,NULL,true,true,0)
                """, UUID.randomUUID(), playerId, operation);

        var completed = story.get(playerId);
        assertThat(completed.currentChapter()).isEqualTo(5);
        assertThat(completed.currentStep()).isEqualTo("AI_3D_TRANSFORM");
        assertThat(completed.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("BUILD_NPC_AFFECTION", "TRY_TEAM_SPORT");
    }

    @Test
    void farmingPlayerWhoHarvestedBeforeWaterReconciliationContinuesAtTheSaleStep() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=2,current_step='TRY_FARMING',started_at=now()-interval '1 hour' WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at) VALUES (?,1,2,'TRY_FISHING',now()-interval '10 minutes')",
                playerId);
        operation("FARM_WATER", "legacy-farm-water");
        UUID crop = jdbc.queryForObject("SELECT id FROM item_definitions ORDER BY code LIMIT 1", UUID.class);
        UUID harvest = operation("FARM_HARVEST", "legacy-farm-harvest");
        itemTransaction(crop, 1, "FARM_HARVEST", harvest, "1 second");

        var saleMission = story.get(playerId);
        assertThat(saleMission.currentChapter()).isEqualTo(2);
        assertThat(saleMission.currentStep()).isEqualTo("SELL_AT_BOOTH");
        assertThat(saleMission.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("TRY_FARMING", "FARM_HARVEST");

        UUID sale = operation("FARM_CROP_SELL", "legacy-farm-sale");
        itemTransaction(crop, -1, "FARM_CROP_SELL", sale, "2 seconds");
        reward("FARM_CROP_SELL", sale, sale, 45);
        assertThat(story.get(playerId).currentStep()).isEqualTo("WALKING_CHALLENGE");
    }

    @Test
    void playersAlreadyPastAnActAreNotPaidRetroactively() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=5,current_step='CREATE_2D_DESIGN' WHERE player_id=?", playerId);
        story.get(playerId);
        assertThat(claims("ACT1_C_EXPERIENCE") + claims("ACT2_B_EXPERIENCE")).isZero();
        assertThat(balance()).isZero();
    }

    private int claims(String code) {
        return jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code=?",
                Integer.class, playerId, code);
    }

    private long balance() {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId);
    }

    // Value: protects=a vehicle movement after any intermediate stop clears the whole four-stop walking attempt, and a checkpoint counts anywhere inside its circle; fails_when=new checkpoint codes are omitted from reset cleanup or the radius shrinks to a dot; why_new=route moved to Gwanghwamun → World Cup Stadium → Eunpyeong Hanok Village → car dealer; seam=none; no_claim=live client auto check-in
    @Test
    void phaseThreeRequiresAFourPointWalkingRaceEndingAtTheCarDealerBeforeDrawingACar() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='WALKING_CHALLENGE' WHERE player_id=?", playerId);

        positions.put(playerId, 80, 80);
        assertThatThrownBy(() -> progression.advanceWalkingChallenge(playerId))
                .hasMessageContaining("광화문광장 출발점");
        positions.put(playerId, 1 + 8, -10.5);
        positions.putDriving(playerId, true);
        assertThatThrownBy(() -> progression.advanceWalkingChallenge(playerId)).hasMessageContaining("자동차에서 내린 뒤");
        positions.putDriving(playerId, false);
        progression.advanceWalkingChallenge(playerId);
        assertThat(story.get(playerId).completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode).contains("WALKING_START");

        positions.put(playerId, -47, -33.5);
        positions.putDriving(playerId, true);
        positions.putDriving(playerId, false);
        progression.advanceWalkingChallenge(playerId);
        assertThat(story.get(playerId).completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .doesNotContain("WALKING_START", "WALKING_WORLDCUP");

        positions.put(playerId, 1, -10.5);
        progression.advanceWalkingChallenge(playerId);
        positions.put(playerId, -47, -33.5 - 8);
        progression.advanceWalkingChallenge(playerId);
        assertThat(story.get(playerId).completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode).contains("WALKING_WORLDCUP");

        positions.put(playerId, 57.6, -86.3);
        assertThatThrownBy(() -> progression.advanceWalkingChallenge(playerId)).hasMessageContaining("경복궁 광화문");
        positions.put(playerId, 1, -24 - 15);
        assertThatThrownBy(() -> progression.advanceWalkingChallenge(playerId)).hasMessageContaining("경복궁 광화문");
        positions.put(playerId, 1, -24);
        progression.advanceWalkingChallenge(playerId);
        assertThat(story.get(playerId).completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("WALKING_EUNPYEONG")
                .doesNotContain("COMPLETE_WALKING_CHALLENGE");

        positions.putDriving(playerId, true);
        positions.putDriving(playerId, false);
        positions.put(playerId, 57.6, -86.3);
        progression.advanceWalkingChallenge(playerId);
        assertThat(story.get(playerId).completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .doesNotContain("WALKING_START", "WALKING_WORLDCUP", "WALKING_EUNPYEONG");

        positions.put(playerId, 1, -10.5);
        progression.advanceWalkingChallenge(playerId);
        positions.put(playerId, -47, -33.5);
        progression.advanceWalkingChallenge(playerId);
        positions.put(playerId, 1, -24);
        progression.advanceWalkingChallenge(playerId);
        positions.put(playerId, 57.6 + 5, -86.3);
        progression.advanceWalkingChallenge(playerId);
        var readyToDraw = story.get(playerId);
        assertThat(readyToDraw.currentStep()).isEqualTo("CREATE_FIRST_VEHICLE");
        assertThat(readyToDraw.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode).contains("COMPLETE_WALKING_CHALLENGE");
        assertThatThrownBy(() -> progression.advanceWalkingChallenge(playerId)).hasMessageContaining("도보 레이스 단계");
    }

    @Test
    void aSavedHandDrawnVehicleCountsForCreationAndEquipment() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='CREATE_FIRST_VEHICLE' WHERE player_id=?", playerId);
        UUID vehicle = UUID.randomUUID();
        UUID op = operation("DRAWN_VEHICLE_CREATE", "story-drawn-car");
        jdbc.update("""
                INSERT INTO drawn_vehicles(id,owner_player_id,name,generator_version,mesh_json,look_json,model_code,business_operation_id)
                SELECT ?,?,'내가 그린 차',1,CAST('{}' AS jsonb),CAST('{}' AS jsonb),model_code,?
                  FROM vehicle_models ORDER BY model_code LIMIT 1
                """, vehicle, playerId, op);

        assertThat(story.get(playerId).currentStep()).isEqualTo("EQUIP_FIRST_VEHICLE");
        jdbc.update("INSERT INTO player_drawn_vehicle_selections(player_id,drawn_vehicle_id) VALUES (?,?)", playerId, vehicle);
        assertThat(story.get(playerId).currentStep()).isEqualTo("GET_DRIVING_LICENSE");
    }

    @Test
    void drivingLicenseNeedsAServerIssuedTestFinishedInTheYardWhileDriving() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='GET_DRIVING_LICENSE' WHERE player_id=?", playerId);
        // 시험 없이 받아 둔 예전 면허만으로는 메인 미션 면허 단계가 넘어가지 않는다
        jdbc.update("INSERT INTO player_driving_licenses(player_id) VALUES (?) ON CONFLICT(player_id) DO NOTHING", playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("GET_DRIVING_LICENSE");
        assertThatThrownBy(() -> progression.passLicenseTest(playerId, null)).hasMessageContaining("코스를 완주");

        positions.put(playerId, 0, 0);
        assertThatThrownBy(() -> progression.startLicenseTest(playerId)).hasMessageContaining("출발선");
        positions.put(playerId, 47.5, -99);
        var tooFast = progression.startLicenseTest(playerId);
        positions.putDriving(playerId, true);
        assertThatThrownBy(() -> progression.passLicenseTest(playerId, tooFast.attemptId())).hasMessageContaining("다시 달려");
        assertThat(jdbc.queryForObject("SELECT reject_reason FROM driving_license_tests WHERE id=?", String.class, tooFast.attemptId())).isEqualTo("too_fast");
        assertThatThrownBy(() -> progression.passLicenseTest(playerId, tooFast.attemptId())).hasMessageContaining("이미 끝난");

        var walked = progression.startLicenseTest(playerId);
        jdbc.update("UPDATE driving_license_tests SET started_at=now()-interval '40 seconds' WHERE id=?", walked.attemptId());
        positions.putDriving(playerId, false);
        assertThatThrownBy(() -> progression.passLicenseTest(playerId, walked.attemptId())).hasMessageContaining("직접 운전");
        assertThat(story.get(playerId).currentStep()).isEqualTo("GET_DRIVING_LICENSE");

        var first = progression.startLicenseTest(playerId);
        var second = progression.startLicenseTest(playerId);
        assertThat(jdbc.queryForObject("SELECT status FROM driving_license_tests WHERE id=?", String.class, first.attemptId())).isEqualTo("ABANDONED");
        jdbc.update("UPDATE driving_license_tests SET started_at=now()-interval '70 seconds' WHERE id=?", second.attemptId());
        positions.putDriving(playerId, true);
        positions.put(playerId, 43.4, -94.5);
        progression.passLicenseTest(playerId, second.attemptId());
        progression.passLicenseTest(playerId, second.attemptId()); // 응답을 못 받고 다시 보낸 신고

        var after = story.get(playerId);
        assertThat(after.currentStep()).isEqualTo("COMPLETE_FIRST_RACE");
        assertThat(after.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode).contains("GET_DRIVING_LICENSE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_driving_licenses WHERE player_id=?", Integer.class, playerId)).isEqualTo(1);
        positions.putDriving(playerId, false);
    }

    @Test
    void firstRaceRequiresAKartAndTheUsedCarIsClaimedAtTheDealer() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='COMPLETE_FIRST_RACE' WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO player_driving_licenses(player_id) VALUES (?)", playerId);

        UUID goldRace = racingResult("gold");
        progression.completedValidatedRace(playerId, goldRace);
        assertThat(story.get(playerId).currentStep()).isEqualTo("COMPLETE_FIRST_RACE");

        UUID kartRace = racingResult("silver");
        progression.completedValidatedRace(playerId, kartRace);
        var awaitingDealer = story.get(playerId);
        assertThat(awaitingDealer.currentStep()).isEqualTo("RECEIVE_FIRST_VEHICLE");
        assertThat(awaitingDealer.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("COMPLETE_FIRST_RACE").doesNotContain("RECEIVE_FIRST_VEHICLE");
        assertThat(awaitingDealer.claimedRewards()).extracting(MainStoryDtos.Reward::code)
                .doesNotContain("FIRST_USED_CAR", "SEOUL_TREASURE_3");

        progression.receiveFirstVehicle(playerId);
        progression.receiveFirstVehicle(playerId); // 응답을 못 받고 매장에서 다시 누른 경우
        var settled = story.get(playerId);
        assertThat(settled.currentChapter()).isEqualTo(4);
        assertThat(settled.currentStep()).isEqualTo("CONSULT_REALTOR");
        assertThat(settled.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode).contains("RECEIVE_FIRST_VEHICLE");
        assertThat(settled.claimedRewards()).extracting(MainStoryDtos.Reward::code).contains("FIRST_USED_CAR", "SEOUL_TREASURE_3");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='FIRST_USED_CAR'", Integer.class, playerId)).isOne();
    }

    @Test
    void phaseFourConsultationStoresReasonAndOnlyAQualifiedMortgagePurchaseCounts() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=4,current_step='CONSULT_REALTOR' WHERE player_id=?", playerId);
        profiles.consultRealtor(playerId, new StoryProfileService.RealtorRequest("FRESH_START", null));
        assertThat(story.get(playerId).currentStep()).isEqualTo("BUY_FIRST_HOME");
        assertThat(profiles.get(playerId)).containsEntry("reason", "새 출발");

        UUID home = ownedHome();
        // 현금으로 산 집과 100냥 미만 대출은 신규 스토리 구매로 인정하지 않는다.
        mortgage(home, 99, true);
        assertThat(story.get(playerId).currentStep()).isEqualTo("BUY_FIRST_HOME");

        UUID storyLoan = mortgage(home, 100, true);
        assertThat(story.get(playerId).currentStep()).isEqualTo("PLACE_FIRST_FURNITURE");
        jdbc.update("UPDATE main_story_progress SET current_step='REPAY_STORY_LOAN' WHERE player_id=?", playerId);
        UUID repay = operation("LOAN_REPAY", "story-repay-" + storyLoan);
        jdbc.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES (?,?, -1,0,'LOAN_REPAY',?,?)",
                UUID.randomUUID(), playerId, storyLoan, repay);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TALK_WITH_AI_NPC");
    }

    @Test
    void phaseFourLegacyHomeUsesCashMortgageAndDoesNotMoveLaterChaptersBack() {
        UUID home = ownedHome();
        jdbc.update("UPDATE main_story_progress SET current_chapter=4,current_step='TALK_WITH_AI_NPC' WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code) VALUES (?,1,4,'BUY_FIRST_HOME')", playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("BUY_FIRST_HOME");
        mortgage(home, 100, true);
        assertThat(story.get(playerId).currentStep()).isEqualTo("BUY_FIRST_HOME");
        mortgage(home, 100, false);
        assertThat(story.get(playerId).currentStep()).isEqualTo("PLACE_FIRST_FURNITURE");

        jdbc.update("UPDATE main_story_progress SET current_chapter=5,current_step='CREATE_2D_DESIGN' WHERE player_id=?", playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("AI_3D_TRANSFORM");
    }

    @Test
    void phaseFourRequiresASuccessfulAiResidentConversationBeforeARequest() {
        // 집 초대 단계는 빠졌음: 그 단계에 머물던 계정도 가구 배치 뒤 AI 대화 단계로 넘어감
        jdbc.update("UPDATE main_story_progress SET current_chapter=4,current_step='INVITE_NPC_HOME' WHERE player_id=?", playerId);
        UUID home = ownedHome();
        mortgage(home, 100, true);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code) VALUES (?,1,4,'CONSULT_REALTOR'),(?,1,4,'BUY_FIRST_HOME'),(?,1,4,'PLACE_FIRST_FURNITURE'),(?,1,4,'REPAY_STORY_LOAN')", playerId, playerId, playerId, playerId);
        jdbc.update("INSERT INTO npc_memories(player_id,npc_code,facts,talks,last_talked_at) VALUES (?,'rangi','오래된 김싸피 대화',1,now()-interval '1 day')", playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TALK_WITH_AI_NPC");
        jdbc.update("INSERT INTO npc_memories(player_id,npc_code,facts,talks,last_talked_at) VALUES (?,'haechi','서울 생활이 궁금해요',1,now())", playerId);

        assertThat(story.get(playerId).currentStep()).isEqualTo("TALK_WITH_AI_NPC");
        // 지금 AI 주민은 김싸피뿐이라 김싸피(rangi)와의 실제 AI 답변도 인정
        jdbc.update("INSERT INTO npc_ai_turns(player_id,npc_code,response_hash) VALUES (?,'rangi',repeat('a',64))", playerId);

        var afterTalk = story.get(playerId);
        assertThat(afterTalk.currentStep()).isEqualTo("BUILD_NPC_AFFECTION");
        assertThat(afterTalk.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode).contains("TALK_WITH_AI_NPC");
    }

    @Test
    void phaseFiveStartsAtAiTransformationAndWaitsForSuccessfulGeneration() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=5,current_step='CREATE_2D_DESIGN' WHERE player_id=?", playerId);
        UUID job = UUID.randomUUID();
        UUID template = jdbc.queryForObject("SELECT id FROM vehicle_templates WHERE code='seoul-car' ORDER BY version LIMIT 1", UUID.class);
        UUID style = jdbc.queryForObject("SELECT id FROM asset_style_profiles ORDER BY version LIMIT 1", UUID.class);
        jdbc.update("""
                INSERT INTO generation_jobs(id,requester_player_id,job_type,vehicle_template_id,style_profile_id,model_name,model_version,status,finished_at)
                VALUES (?,?, 'IMAGE_TO_VEHICLE',?,?,'story-failed','1','FAILED',now())
                """, UUID.randomUUID(), playerId, template, style);
        assertThat(story.get(playerId).currentStep()).isEqualTo("AI_3D_TRANSFORM");
        jdbc.update("""
                INSERT INTO generation_jobs(id,requester_player_id,job_type,vehicle_template_id,style_profile_id,model_name,model_version,status)
                VALUES (?,?,'IMAGE_TO_VEHICLE',?,?,'story-test','1','QUEUED')
                """, job, playerId, template, style);
        UUID source = UUID.randomUUID();
        jdbc.update("INSERT INTO uploaded_files(id,uploader_player_id,purpose,storage_key) VALUES (?,?,'GENERATION_SOURCE',?)",
                source, playerId, "story/source/" + source);
        jdbc.update("INSERT INTO generation_job_inputs(generation_job_id,uploaded_file_id,view_role) VALUES (?,?,'FRONT')",
                job, source);

        var submitted = story.get(playerId);
        assertThat(submitted.currentStep()).isEqualTo("AI_3D_TRANSFORM");
        assertThat(submitted.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .doesNotContain("CREATE_2D_DESIGN", "AI_3D_TRANSFORM");

        jdbc.update("UPDATE generation_jobs SET status='SUCCEEDED',progress_percent=100,finished_at=now() WHERE id=?", job);
        UUID file = UUID.randomUUID();
        jdbc.update("INSERT INTO uploaded_files(id,uploader_player_id,purpose,storage_key) VALUES (?,?,'GENERATION_RESULT',?)",
                file, playerId, "story/result/" + file);
        UUID artifact = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO generation_artifacts(id,generation_job_id,model_file_id,validation_status,polygon_count,file_size_bytes,width_m,height_m,length_m)
                VALUES (?,?,?,'PASSED',100,1024,1,1,1)
                """, artifact, job, file);
        UUID asset = UUID.randomUUID();
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'VEHICLE',?,'ACTIVE')", asset, playerId);
        jdbc.update("INSERT INTO generated_assets(owned_asset_id,generation_job_id,generation_artifact_id) VALUES (?,?,?)", asset, job, artifact);

        var transformed = story.get(playerId);
        assertThat(transformed.currentStep()).isEqualTo("USE_CREATION");
        assertThat(transformed.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode).contains("AI_3D_TRANSFORM");

        UUID unrelated = UUID.randomUUID();
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'VEHICLE',?,'ACTIVE')", unrelated, playerId);
        UUID world = jdbc.queryForObject("SELECT id FROM worlds WHERE code='seoul-island'", UUID.class);
        jdbc.update("INSERT INTO player_vehicle_selections(player_id,world_id,vehicle_asset_id) VALUES (?,?,?)", playerId, world, unrelated);
        assertThat(story.get(playerId).currentStep()).isEqualTo("USE_CREATION");
        jdbc.update("UPDATE player_vehicle_selections SET vehicle_asset_id=?,updated_at=now() WHERE player_id=? AND world_id=?",
                asset, playerId, world);
        assertThat(story.get(playerId).currentStep()).isEqualTo("FULFILL_NPC_COMMISSION");
    }

    @Test
    void casinoIsAnOptionalTrackedMissionWithAnIdempotentBonus() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=2,current_step='TRY_DELIVERY' WHERE player_id=?", playerId);
        assertThat(story.get(playerId).sideMissions()).isEmpty();
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='WALKING_CHALLENGE' WHERE player_id=?", playerId);
        assertThat(story.get(playerId).sideMissions()).singleElement().satisfies(mission -> assertThat(mission.status()).isEqualTo("AVAILABLE"));
        UUID op = operation("CASINO_SPIN", "hidden-casino");
        jdbc.update("INSERT INTO casino_spins(id,player_id,business_operation_id,reel_a,reel_b,reel_c,wager,payout) VALUES (?,?,?,1,2,3,100,0)",
                UUID.randomUUID(), playerId, op);

        var found = story.get(playerId);
        assertThat(found.sideMissions()).singleElement().satisfies(mission -> {
            assertThat(mission.code()).isEqualTo("CASINO_NIGHT");
            assertThat(mission.status()).isEqualTo("COMPLETED");
            assertThat(mission.rewardCoins()).isEqualTo(250);
        });
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId)).isEqualTo(250);
        story.get(playerId);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId)).isEqualTo(250);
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

    private UUID racingResult(String tier) {
        UUID raceId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO racing_results(id,player_id,race_id,idempotency_key,request_hash,tier,car_id,car_key,stats,
                  map_id,laps,ai_count,dnf,finish_rank,finish_time,best_lap_time,lap_times,response_json,created_at,mode)
                VALUES (?,?,?, ?,repeat('0',64),?, 'story-car','default',CAST('{}' AS jsonb),
                  'story-map',2,5,false,1,60,30,CAST('[30,30]' AS jsonb),CAST('{}' AS jsonb),now(),'record')
                """, UUID.randomUUID(), playerId, raceId, "story-race-" + raceId, tier);
        return raceId;
    }

    private UUID ownedHome() {
        UUID asset = UUID.randomUUID();
        UUID parcel = jdbc.queryForObject("""
                SELECT pp.id FROM property_parcels pp
                 WHERE pp.property_class IN ('HOME','APARTMENT','OFFICETEL')
                   AND NOT EXISTS(SELECT 1 FROM property_instances pi WHERE pi.parcel_id=pp.id AND pi.released_at IS NULL)
                 ORDER BY pp.id LIMIT 1
                """, UUID.class);
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status,tradable) VALUES (?,'PROPERTY',?,'ACTIVE',FALSE)", asset, playerId);
        jdbc.update("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price) VALUES (?,?, 'HOME',1000)", asset, parcel);
        return asset;
    }

    private UUID mortgage(UUID home, long amount, boolean purchaseInSameOperation) {
        UUID loan = UUID.randomUUID();
        UUID op = operation(purchaseInSameOperation ? "LOAN_MORTGAGE" : "LOAN_CASH", "story-loan-" + loan);
        jdbc.update("""
                INSERT INTO loans(id,player_id,kind,collateral_asset_id,principal,principal_left,daily_rate_bps,accrued_until,due_at,foreclose_at,business_operation_id)
                VALUES (?,?,?,?,?,?,100,now(),now()+interval '14 days',now()+interval '21 days',?)
                """, loan, playerId, purchaseInSameOperation ? "MORTGAGE" : "CASH", home, amount, amount, op);
        jdbc.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type) VALUES (?,?,?,?, 'LOAN_DISBURSE',?,?,?)",
                UUID.randomUUID(), playerId, amount, amount, loan, op, purchaseInSameOperation ? "LOAN_CREDIT" : "PRIMARY");
        if (purchaseInSameOperation) {
            jdbc.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES (?,?, -1000,0,'PROPERTY_BUY',?,?)",
                    UUID.randomUUID(), playerId, home, op);
        }
        return loan;
    }

    private UUID acceptedMinigame(String gameId, String inputMode) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO minigame_runs(id,player_id,game_id,seed,started_at,status,submitted_at,score,awarded_coins,input_mode)
                VALUES (?,?,?,1,now()-interval '1 minute','ACCEPTED',now(),100,30,?)
                """, id, playerId, gameId, inputMode);
        return id;
    }

    private void reward(String reason, UUID reasonId, UUID operation, long amount) {
        long balance = jdbc.queryForObject("UPDATE players SET coin_balance=coin_balance+? WHERE id=? RETURNING coin_balance", Long.class, amount, playerId);
        jdbc.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES (?,?,?,?,?,?,?)",
                UUID.randomUUID(), playerId, amount, balance, reason, reasonId, operation);
    }

    private void itemTransaction(UUID item, int quantity, String reason, UUID operation, String age) {
        jdbc.update("""
                INSERT INTO item_transactions(id,player_id,item_definition_id,quantity_delta,reason_type,reason_id,business_operation_id,created_at)
                VALUES (?,?,?,?,?,?,?,now()+(?::interval))
                """, UUID.randomUUID(), playerId, item, quantity, reason, operation, operation, age);
    }
}
