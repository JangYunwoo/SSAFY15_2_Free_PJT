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
                .containsExactly("서울 상경", "첫 자동차", "먹고살기와 운전", "서울 정착", "이웃의 부탁", "마지막 보물");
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
    void openingRemiWithSavedProfileAndPlacesDoesNotCompleteHerConversation() {
        jdbc.update("UPDATE main_story_progress SET current_step='TALK_TO_LOCAL' WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO player_profiles(player_id,story) VALUES (?,CAST(? AS jsonb))",
                playerId, "{\"hobby\":\"음악\",\"rest\":\"산책\"}");
        jdbc.update("INSERT INTO player_place_discoveries(player_id,place_code,discovery_source) VALUES (?,'karaoke','VISIT')", playerId);

        progression.talkedToLocalNpc(playerId);

        assertThat(story.get(playerId).currentStep()).isEqualTo("TALK_TO_LOCAL");
        assertThat(balance()).isZero();
        assertThat(claims("SEOUL_ARRIVAL_BONUS")).isZero();
    }

    @Test
    void remiAnswersAndVerifiedVisitAreRequiredAndIdempotent() {
        jdbc.update("UPDATE main_story_progress SET current_step='TALK_TO_LOCAL' WHERE player_id=?", playerId);
        var center = jdbc.queryForMap("SELECT center_x,center_z FROM story_discoverable_places WHERE place_code='karaoke'");
        positions.put(playerId, ((Number) center.get("center_x")).doubleValue(), ((Number) center.get("center_z")).doubleValue());
        discoveries.discoverVisit(playerId, "karaoke");
        assertThatThrownBy(() -> profiles.remiConversation(playerId, new StoryProfileService.RemiRequest("노래", " "))).isInstanceOf(RuntimeException.class);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TALK_TO_LOCAL");
        profiles.remiConversation(playerId, new StoryProfileService.RemiRequest("노래", "산책"));
        profiles.remiConversation(playerId, new StoryProfileService.RemiRequest("게임", "낮잠"));
        assertThat(profiles.get(playerId)).containsEntry("hobby", "노래").containsEntry("rest", "산책");
        assertThat(story.get(playerId).currentStep()).isEqualTo("DISCOVER_FIRST_PLACE");
        positions.put(playerId, 10000, 10000);
        assertThatThrownBy(() -> discoveries.discoverVisit(playerId, "karaoke")).isInstanceOf(RuntimeException.class);
        assertThat(story.get(playerId).currentStep()).isEqualTo("DISCOVER_FIRST_PLACE");
        positions.put(playerId, ((Number) center.get("center_x")).doubleValue(), ((Number) center.get("center_z")).doubleValue());
        discoveries.discoverVisit(playerId, "karaoke");
        discoveries.discoverVisit(playerId, "karaoke");
        assertThat(story.get(playerId).currentChapter()).isEqualTo(2);
        assertThat(balance()).isZero();
        assertThat(claims("SEOUL_ARRIVAL_BONUS")).isOne();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id=? AND dedupe_key='story:SEOUL_ARRIVAL_BONUS'", Integer.class, playerId)).isOne();
    }

    @Test
    void phaseOneRunsWithoutRoundTripsAndFinishesWithAPhoneReport() {
        progression.talkedToKimssafy(playerId);
        progression.talkedToKimssafy(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("REUNION_TALK");
        profiles.reunion(playerId, new StoryProfileService.ReunionRequest(null, "SECRET_BASE", null, false));
        assertThat(story.get(playerId).currentStep()).isEqualTo("TOUR_GWANGHWAMUN");

        walkGyeongbokLap();
        assertThat(story.get(playerId).currentStep()).isEqualTo("OPEN_MAP");
        progression.openedMap(playerId);
        // 1101 #5: 지도를 연 뒤 걸어서 홍대 → 홍대 세 곳 둘러보기 → 레미 (지하철은 2장)
        assertThat(story.get(playerId).currentStep()).isEqualTo("WALK_TO_HONGDAE");
        positions.put(playerId, 1, -10);
        assertThatThrownBy(() -> progression.arrivedHongdae(playerId)).hasMessageContaining("홍대");
        positions.put(playerId, -38, 16);
        progression.arrivedHongdae(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("EXPLORE_HONGDAE");
        progression.talkedToLocalNpc(playerId); // 둘러보기 전에 레미와 말해도 둘러보기는 남는다
        assertThat(story.get(playerId).currentStep()).isEqualTo("EXPLORE_HONGDAE");
        assertThatThrownBy(() -> progression.visitHongdaeSpot(playerId, "HONGDAE_SPOT_PARK")).hasMessageContaining("놀이터");
        for (var spot : StoryProgressionService.HONGDAE_SPOTS.reversed()) { // 아무 순서로
            positions.put(playerId, spot.x(), spot.z());
            progression.visitHongdaeSpot(playerId, spot.code());
        }
        assertThat(story.get(playerId).currentStep()).isEqualTo("TALK_TO_LOCAL");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_treasures WHERE player_id=?", Integer.class, playerId)).isZero();
        profiles.remiConversation(playerId, new StoryProfileService.RemiRequest("노래", "산책"));
        assertThat(story.get(playerId).currentStep()).isEqualTo("DISCOVER_FIRST_PLACE");
        var center = jdbc.queryForMap("SELECT center_x,center_z FROM story_discoverable_places WHERE place_code='gyeongbok'");
        positions.put(playerId, ((Number) center.get("center_x")).doubleValue(), ((Number) center.get("center_z")).doubleValue());
        discoveries.discoverVisit(playerId, "gyeongbok");
        var secondPhase = story.get(playerId);
        assertThat(secondPhase.currentChapter()).isEqualTo(2);
        assertThat(secondPhase.currentStep()).isEqualTo("CREATE_STARTER_VEHICLE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_treasures WHERE player_id=?", Integer.class, playerId)).isOne();
        // 서울 정착 지원금 1,000냥은 메일로 알리고 서울시청 민원실에서 받는다 — 받기 전에는 지갑에 안 들어간다
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId)).isZero();
        assertThat(secondPhase.claimedRewards()).extracting(MainStoryDtos.Reward::code)
                .contains("SEOUL_ARRIVAL_BONUS", "SEOUL_TREASURE_1");
        Long arrivalMail = jdbc.queryForObject("SELECT id FROM player_mail WHERE player_id=? AND dedupe_key='story:SEOUL_ARRIVAL_BONUS' AND attachment_coins=1000 AND claimed_at IS NULL",
                Long.class, playerId);
        assertThatThrownBy(() -> mail.claim(playerId, arrivalMail)).isInstanceOf(ApiProblem.class)
                .satisfies(e -> assertThat(((ApiProblem) e).code()).isEqualTo("CLAIM_AT_CITY_HALL"));
        assertThat(mail.cityHallPending(playerId).toString()).contains("code=SEOUL_ARRIVAL_BONUS", "coins=1000");
        assertThat(mail.claimAtCityHall(playerId, arrivalMail).get("coins")).isEqualTo(1_000L);
        assertThat(mail.cityHallPending(playerId).get("items")).asList().isEmpty();
        secondPhase = story.get(playerId);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId)).isEqualTo(1_000);
        assertThat(secondPhase.coinBalance()).isEqualTo(1_000);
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
                .contains("MEET_KIMSSAFY", "REUNION_TALK", "TOUR_GWANGHWAMUN", "OPEN_MAP", "WALK_TO_HONGDAE", "EXPLORE_HONGDAE",
                        "TALK_TO_LOCAL", "DISCOVER_FIRST_PLACE", "REPORT_FIRST_DISCOVERY")
                .doesNotContain("FIRST_DOODLE", "SUBWAY_RIDE");

        assertThat(story.get(playerId).currentStep()).isEqualTo("CREATE_STARTER_VEHICLE");
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='RIDE_TO_BORI' WHERE player_id=?", playerId);
        // 3장 첫 이동은 지하철 — 왕십리역에서 내려야 도착 (어느 역에서 타든)
        progression.completedSubwayRide(playerId, "cityhall", "gangnam");
        assertThat(story.get(playerId).currentStep()).isEqualTo("RIDE_TO_BORI");
        progression.completedSubwayRide(playerId, "hongdae", "wangsimni");
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_DELIVERY");
        assertThat(jdbc.queryForObject("""
                SELECT evidence_json->>'source' FROM main_story_step_completions WHERE player_id=? AND step_code='RIDE_TO_BORI'
                """, String.class, playerId)).isEqualTo("subway");
    }

    // Value: protects=1101 #5 #6 #7 movement steps pass however the player travels; fails_when=already-in-Hongdae players repeat the walk, Bori/Yuna talks do not advance; why_new=story travel redesign; seam=none; no_claim=client guide arrows
    @Test
    void movementStepsPassOnArrivalOrTalkingToTheTarget() {
        progression.talkedToKimssafy(playerId);
        profiles.reunion(playerId, new StoryProfileService.ReunionRequest(null, "SECRET_BASE", null, false));
        walkGyeongbokLap();
        positions.put(playerId, -40, 10); // 이미 홍대에 있으면 지도를 여는 순간 걸어가기는 건너뛴다
        progression.openedMap(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("EXPLORE_HONGDAE");
        assertThat(jdbc.queryForObject("""
                SELECT evidence_json->>'verifiedBy' FROM main_story_step_completions WHERE player_id=? AND step_code='WALK_TO_HONGDAE'
                """, String.class, playerId)).isEqualTo("already_there");

        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='RIDE_TO_BORI' WHERE player_id=?", playerId);
        progression.metBori(playerId); // 지하철을 안 타고 와서 보리와 이야기해도 통과
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_DELIVERY");

        jdbc.update("UPDATE main_story_progress SET current_step='MEET_YUNA' WHERE player_id=?", playerId);
        progression.metYuna(playerId); // 강남역 발견 없이도 유나와 이야기하면 통과
        progression.metYuna(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_MINIGAME");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_step_completions WHERE player_id=? AND step_code='MEET_YUNA'", Integer.class, playerId)).isOne();
    }

    @Test
    void travelMigrationMovesParkedSubwayRidersToTheFirstDiscovery() throws Exception {
        String sql = new String(new org.springframework.core.io.ClassPathResource(
                "db/migration/V20261101034334__story_travel_hongdae_walk.sql").getInputStream().readAllBytes(),
                java.nio.charset.StandardCharsets.UTF_8);
        jdbc.update("UPDATE main_story_progress SET current_chapter=1,current_step='SUBWAY_RIDE' WHERE player_id=?", playerId);
        jdbc.execute(sql);
        assertThat(jdbc.queryForObject("SELECT current_step FROM main_story_progress WHERE player_id=?", String.class, playerId))
                .isEqualTo("DISCOVER_FIRST_PLACE");
        jdbc.update("UPDATE main_story_progress SET current_chapter=2,current_step='TRY_DELIVERY' WHERE player_id=?", playerId);
        jdbc.execute(sql);
        assertThat(jdbc.queryForObject("SELECT current_step FROM main_story_progress WHERE player_id=?", String.class, playerId))
                .isEqualTo("TRY_DELIVERY");
    }

    @Test
    void gyeongbokLapRejectsSkippedOrRemoteCheckpoints() {
        progression.talkedToKimssafy(playerId);
        profiles.reunion(playerId, new StoryProfileService.ReunionRequest(null, "SECRET_BASE", null, false));

        positions.put(playerId, 6.5, -22.6);
        assertThatThrownBy(() -> progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_GATE_EAST"))
                .hasMessageContaining("출발점");
        // 예전 출발점(광화문광장 안)은 이제 한 바퀴 코스가 아니다
        positions.put(playerId, 0.5, -7.2);
        assertThatThrownBy(() -> progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_GATE_WEST"))
                .hasMessageContaining("출발점");

        positions.put(playerId, -4.5, -22.6);
        progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_GATE_WEST");
        positions.put(playerId, -12.3, -48.2);
        assertThatThrownBy(() -> progression.advanceGyeongbokLap(playerId, "GYEONGBOK_LAP_NORTHWEST"))
                .hasMessageContaining("서쪽");
        assertThat(story.get(playerId).currentStep()).isEqualTo("TOUR_GWANGHWAMUN");
    }

    /** 경복궁 담장 바깥 여섯 지점을 시계방향으로 차례로 밟는다 (서버 GYEONGBOK_LAP 자리 그대로). */
    private void walkGyeongbokLap() {
        for (var checkpoint : StoryProgressionService.GYEONGBOK_LAP) {
            positions.put(playerId, checkpoint.x(), checkpoint.z());
            progression.advanceGyeongbokLap(playerId, checkpoint.code());
        }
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

        // RETURN_AFTER_LOCAL → (없어진) 첫 장소 발견 → 바로 1장 마무리 (폰 보고)
        jdbc.update("UPDATE main_story_progress SET current_step='RETURN_AFTER_LOCAL' WHERE player_id=?", playerId);
        progression.reconcile(playerId);
        progression.reconcile(playerId);
        var second = story.get(playerId);
        assertThat(second.currentChapter()).isEqualTo(2);
        assertThat(second.currentStep()).isEqualTo("CREATE_STARTER_VEHICLE");
        assertThat(second.pendingCompletionChapters()).containsExactly(1);
        assertThat(claims("SEOUL_ARRIVAL_BONUS")).isOne();
        assertThat(balance()).as("1,000냥은 시청 민원실에서 받는다").isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id=? AND dedupe_key='story:SEOUL_ARRIVAL_BONUS'", Integer.class, playerId))
                .as("다시 정리해도 메일은 한 통").isOne();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_treasures WHERE player_id=?", Integer.class, playerId)).isOne();
        progression.talkedToKimssafy(playerId);
        assertThat(balance()).isZero();
        mail.claimAtCityHall(playerId);
        assertThat(balance()).isEqualTo(1_000);
    }

    @Test
    void cityHallListsEachPendingFundAsASlotAndClaimsThemOneByOne() {
        progression.talkedToKimssafy(playerId);
        jdbc.update("UPDATE main_story_progress SET current_step='RETURN_AFTER_LOCAL' WHERE player_id=?", playerId);
        progression.reconcile(playerId);
        assertThat(story.get(playerId).currentChapter()).isEqualTo(2);
        // 1장 정착 지원금을 안 받은 채 2장 생활 정착 지원금 메일도 온 경우 (민원실에 한 번에 감)
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='TRY_FISHING' WHERE player_id=?", playerId);
        reward("FISH_SALE", UUID.randomUUID(), null, 10);
        progression.reconcile(playerId);
        long fish = balance();
        @SuppressWarnings("unchecked")
        var items = (java.util.List<java.util.Map<String, Object>>) mail.cityHallPending(playerId).get("items");
        assertThat(items).extracting(i -> i.get("code")).containsExactly("SEOUL_ARRIVAL_BONUS", "FARM_STARTER_FUND");
        assertThat(items).extracting(i -> i.get("coins")).containsExactly(1_000L, 520L);
        long farmMail = (Long) items.get(1).get("id");
        assertThat(mail.claimAtCityHall(playerId, farmMail).get("coins")).as("고른 슬롯만").isEqualTo(520L);
        assertThat(balance()).isEqualTo(fish + 520);
        assertThatThrownBy(() -> mail.claimAtCityHall(playerId, farmMail)).isInstanceOf(ApiProblem.class)
                .satisfies(e -> assertThat(((ApiProblem) e).code()).isEqualTo("CITY_HALL_NOTHING"));
        assertThat(mail.cityHallPending(playerId).toString()).contains("SEOUL_ARRIVAL_BONUS").doesNotContain("FARM_STARTER_FUND");
        mail.claimAtCityHall(playerId, (Long) items.get(0).get("id"));
        assertThat(balance()).isEqualTo(fish + 520 + 1_000);
        assertThat(mail.cityHallPending(playerId).get("items")).asList().isEmpty();
    }

    @Test
    void insertedRelayStepsNeverMoveExistingPlayersBackward() {
        // 없어진 '첫 장소 발견'에 머문 계정은 뒤로 가지 않고 1장을 마친다 (1102)
        jdbc.update("UPDATE main_story_progress SET current_chapter=1,current_step='DISCOVER_FIRST_PLACE' WHERE player_id=?", playerId);
        progression.reconcile(playerId);
        assertThat(story.get(playerId).currentChapter()).isEqualTo(2);
        assertThat(story.get(playerId).currentStep()).isEqualTo("CREATE_STARTER_VEHICLE");

        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='TRY_MINIGAME' WHERE player_id=?", playerId);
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
                .hasMessageContaining("동글서울 밖");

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
    void phaseThreeRequiresAllFourLivelihoodsAndFundsTheFarmOnce() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='TRY_DELIVERY' WHERE player_id=?", playerId);

        UUID run = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO quest_runs(id,player_id,quest_definition_id,attempt_no,status,current_count,target_count,reward_coins_snapshot,content_version_id,claimed_at)
                SELECT ?,?,id,1,'CLAIMED',10,10,reward_coins,content_version_id,now()
                  FROM quest_definitions WHERE code='FRUIT_DELIVERY_001'
                """, run, playerId);
        reward("QUEST_REWARD", run, null, 100);
        assertThat(story.get(playerId).currentStep()).isEqualTo("MEET_YUNA");
        // 강남역을 지나가기만 하면(장소 발견) 유나 단계는 그대로 — 유나와 이야기해야 통과 (1102)
        jdbc.update("""
                INSERT INTO player_place_discoveries(player_id,place_code,discovery_source)
                VALUES (?,'gangnamstn','VISIT') ON CONFLICT DO NOTHING
                """, playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("MEET_YUNA");
        progression.metYuna(playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_MINIGAME");

        // 카메라가 없는 게임은 MEDIAPIPE 로 적혀 있어도 인정하지 않는다
        UUID noCameraRun = acceptedMinigame("bug", "MEDIAPIPE");
        UUID noCameraOperation = operation("MINIGAME_RUN", "living-game-bug");
        reward("GAME_REWARD", noCameraRun, noCameraOperation, 30);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_MINIGAME");

        // 유나의 K-팝 포즈 챌린지가 아닌 카메라 게임은 처음 해 봐도 미션이 아니다 (2026-11-02)
        UUID paradeRun = acceptedMinigame("parade", "MEDIAPIPE");
        UUID paradeOperation = operation("MINIGAME_RUN", "living-game-parade");
        reward("GAME_REWARD", paradeRun, paradeOperation, 30);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_MINIGAME");
        UUID fruitRun = acceptedMinigame("fruit", "KEYBOARD");
        UUID fruitOperation = operation("MINIGAME_RUN", "living-game-fruit");
        reward("GAME_REWARD", fruitRun, fruitOperation, 30);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_MINIGAME");

        // 이 단계 전에 해 본 K-팝이어도 다시 끝내면 완료 · 키보드 판도 인정 (입력 방식은 묻지 않는다)
        jdbc.update("INSERT INTO minigame_runs(id,player_id,game_id,seed,started_at,status,submitted_at,score,awarded_coins,input_mode) VALUES (?,?,'kpop',1,now()-interval '3 minutes','ACCEPTED',now()-interval '2 minutes',100,0,'MEDIAPIPE')",
                UUID.randomUUID(), playerId);
        UUID keyboardRun = acceptedMinigame("kpop", "KEYBOARD");
        UUID gameOperation = operation("MINIGAME_RUN", "living-game-keyboard");
        reward("GAME_REWARD", keyboardRun, gameOperation, 30);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_FISHING");
        assertThat(jdbc.queryForObject("SELECT evidence_json->>'verifiedBy' FROM main_story_step_completions WHERE player_id=? AND step_code='TRY_MINIGAME'",
                String.class, playerId)).isEqualTo("camera_game_reward");

        reward("FISH_SALE", UUID.randomUUID(), null, 10);
        var farm = story.get(playerId);
        assertThat(farm.currentStep()).isEqualTo("TRY_FARMING");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='FARM_STARTER_FUND'", Integer.class, playerId)).isOne();
        // 생활 정착 지원금은 메일로 알리고 서울시청 민원실에서 받는다 — 받기 전에는 지갑에 안 들어간다
        assertThat(balance()).isEqualTo(230);
        assertThat(farm.farmingStep()).isEqualTo("FUND");
        story.get(playerId);
        Long fundMail = jdbc.queryForObject("SELECT id FROM player_mail WHERE player_id=? AND kind='STORY_REWARD' AND attachment_coins=520 AND claimed_at IS NULL",
                Long.class, playerId);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id=? AND kind='STORY_REWARD'", Integer.class, playerId))
                .as("다시 조회해도 메일은 한 통").isOne();
        // 메일 목록에는 시청에서 받는 첨부로 보이고, 메일함 [받기] 로는 못 받는다
        assertThat(mail.list(playerId, null).toString()).contains("claimAt=cityhall");
        assertThatThrownBy(() -> mail.claim(playerId, fundMail)).isInstanceOf(ApiProblem.class)
                .satisfies(e -> assertThat(((ApiProblem) e).code()).isEqualTo("CLAIM_AT_CITY_HALL"));
        assertThat(balance()).as("메일함에서는 안 들어옴").isEqualTo(230);
        var claimed = mail.claimAtCityHall(playerId);
        assertThat(claimed.get("id")).isEqualTo(fundMail);
        assertThat(claimed.get("coins")).isEqualTo(520L);
        assertThat(balance()).isEqualTo(750);
        assertThatThrownBy(() -> mail.claimAtCityHall(playerId)).isInstanceOf(ApiProblem.class)
                .satisfies(e -> assertThat(((ApiProblem) e).code()).isEqualTo("CITY_HALL_NOTHING"));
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
        assertThat(harvestMission.currentChapter()).isEqualTo(3);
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
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at) VALUES (?,1,4,'SETTLE_UPKEEP',now()-interval '1 second')", playerId);

        // 4장 주민 부탁은 뺐음 (1102): 그 단계에 머물던 계정은 오리배로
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
        jdbc.update("UPDATE main_story_progress SET current_chapter=4,current_step='TRY_TEAM_SPORT' WHERE player_id=?", playerId);
        jdbc.update("""
                INSERT INTO minigame_runs(id,player_id,game_id,seed,started_at,status,submitted_at,score,awarded_coins,input_mode)
                VALUES (?,?, 'duckboat',1,now()-interval '10 minutes','ACCEPTED',now()-interval '10 minutes',100,0,'KEYBOARD')
                """, UUID.randomUUID(), playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at) VALUES (?,1,4,'SETTLE_UPKEEP',now()-interval '1 minute')", playerId);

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
        assertThat(completed.currentStep()).isEqualTo("FULFILL_NPC_COMMISSION");
        assertThat(completed.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("SETTLE_UPKEEP", "TRY_TEAM_SPORT");

        // 5장 주민이랑 친해지기: 오리배 전에 끝낸 부탁은 안 치고, 그 뒤 아무 종류 부탁 하나면 6장으로
        jdbc.update("INSERT INTO npc_requests(player_id,npc_code,island_day,request_id,kind,goal,state,done_at) VALUES (?,'remi',1,'old-tell','tell','kpop','done',now()-interval '5 minutes')", playerId);
        assertThat(story.get(playerId).currentChapter()).isEqualTo(5);
        jdbc.update("INSERT INTO npc_requests(player_id,npc_code,island_day,request_id,kind,goal,state,done_at) VALUES (?,'remi',2,'new-tell','tell','kpop','done',now()+interval '1 second')", playerId);
        assertThat(story.get(playerId).currentChapter()).isEqualTo(6);
    }

    @Test
    void farmingPlayerWhoHarvestedBeforeWaterReconciliationContinuesAtTheSaleStep() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='TRY_FARMING',started_at=now()-interval '1 hour' WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at) VALUES (?,1,3,'TRY_FISHING',now()-interval '10 minutes')",
                playerId);
        operation("FARM_WATER", "legacy-farm-water");
        UUID crop = jdbc.queryForObject("SELECT id FROM item_definitions ORDER BY code LIMIT 1", UUID.class);
        UUID harvest = operation("FARM_HARVEST", "legacy-farm-harvest");
        itemTransaction(crop, 1, "FARM_HARVEST", harvest, "1 second");

        var saleMission = story.get(playerId);
        assertThat(saleMission.currentChapter()).isEqualTo(3);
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

    // Value: protects=1101 #11 seven-spot clockwise walking race ending at the dealer; a vehicle movement after any stop clears the attempt; fails_when=spots drift from the client table, order is not enforced, or reset misses the new codes; why_new=route moved to 7 Seoul spots; seam=none; no_claim=live client auto check-in
    @Test
    void phaseThreeWalksSevenSpotsClockwiseThenTheDealer() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='WALKING_CHALLENGE' WHERE player_id=?", playerId);
        var route = StoryProgressionService.WALKING_CHALLENGE;
        assertThat(route).extracting(StoryProgressionService.WalkingCheckpoint::code).containsExactly(
                "WALKING_ROSEPARK", "WALKING_GWANGJIN", "WALKING_SEONGSU", "WALKING_YONGSAN", "WALKING_MAPO",
                "WALKING_WORLDCUP", "WALKING_NORTH_GREEN", "COMPLETE_WALKING_CHALLENGE");

        positions.put(playerId, 1, -10.5);
        assertThatThrownBy(() -> progression.advanceWalkingChallenge(playerId)).hasMessageContaining("중랑장미공원");
        // 큰 원 가장자리를 막 넘은 순간 (서버 위치가 조금 늦어도) 통과 · 여유보다 더 멀면 안 됨
        positions.put(playerId, route.get(0).x() + route.get(0).radius() + StoryProgressionService.WALKING_EDGE_SLACK + 0.5, route.get(0).z());
        assertThatThrownBy(() -> progression.advanceWalkingChallenge(playerId)).hasMessageContaining("중랑장미공원");
        positions.put(playerId, route.get(0).x() + route.get(0).radius() + 2, route.get(0).z());
        positions.putDriving(playerId, true);
        assertThatThrownBy(() -> progression.advanceWalkingChallenge(playerId)).hasMessageContaining("자동차에서 내린 뒤");
        positions.putDriving(playerId, false);
        progression.advanceWalkingChallenge(playerId);
        // 순서를 건너뛰면 안 된다
        positions.put(playerId, route.get(2).x(), route.get(2).z());
        assertThatThrownBy(() -> progression.advanceWalkingChallenge(playerId)).hasMessageContaining("광진");
        // 중간에 차를 타면 처음부터
        positions.putDriving(playerId, true);
        positions.putDriving(playerId, false);
        positions.put(playerId, route.get(1).x(), route.get(1).z());
        progression.advanceWalkingChallenge(playerId);
        assertThat(story.get(playerId).completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .doesNotContain("WALKING_ROSEPARK", "WALKING_GWANGJIN");

        for (var checkpoint : route) {
            positions.put(playerId, checkpoint.x(), checkpoint.z());
            progression.advanceWalkingChallenge(playerId);
        }
        var license = story.get(playerId);
        assertThat(license.currentStep()).isEqualTo("GET_DRIVING_LICENSE");
        assertThat(license.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode).contains("COMPLETE_WALKING_CHALLENGE");
        assertThatThrownBy(() -> progression.advanceWalkingChallenge(playerId)).hasMessageContaining("도보 레이스 단계");
    }

    @Test
    void drawingAFirstCarIsOptionalAndParkedAccountsMoveToTheLicenseTest() throws Exception {
        for (String parked : new String[] { "CREATE_FIRST_VEHICLE", "EQUIP_FIRST_VEHICLE" }) {
            jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step=? WHERE player_id=?", parked, playerId);
            assertThat(story.get(playerId).currentStep()).as(parked).isEqualTo("GET_DRIVING_LICENSE");
        }
        String sql = new String(new org.springframework.core.io.ClassPathResource(
                "db/migration/V20261031032905__story_acts_content_passport.sql").getInputStream().readAllBytes(),
                java.nio.charset.StandardCharsets.UTF_8);
        String update = sql.substring(sql.lastIndexOf("UPDATE main_story_progress"));
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='EQUIP_FIRST_VEHICLE' WHERE player_id=?", playerId);
        jdbc.execute(update);
        assertThat(jdbc.queryForObject("SELECT current_step FROM main_story_progress WHERE player_id=?", String.class, playerId))
                .isEqualTo("GET_DRIVING_LICENSE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=?", Integer.class, playerId)).isZero();
    }

    // Value: protects=1102 첫 차 버그 — 차고 그리기 저장(DRAWN_VEHICLE_SAVE, 200냥)도 냥을 낸 첫 차로 인정; fails_when=그린 탈것 저장이 첫 차 단계를 끝내지 못함; why_new=신고된 막힘; seam=none; no_claim=garage UI
    @Test
    void paidDrawnVehicleSaveAfterTheLicenseCountsAsTheFirstCar() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='RECEIVE_FIRST_VEHICLE' WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO player_driving_licenses(player_id) VALUES (?)", playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at) VALUES (?,1,3,'GET_DRIVING_LICENSE',now()-interval '30 minutes')", playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("RECEIVE_FIRST_VEHICLE");

        UUID op = operation("DRAWN_VEHICLE_SAVE", "story-drawn-car");
        jdbc.update("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id)
                VALUES (?,?,-200,0,'DRAWN_VEHICLE_SAVE',?,?)
                """, UUID.randomUUID(), playerId, op, op);
        assertThat(story.get(playerId).currentStep()).isEqualTo("COMPLETE_FIRST_RACE");
    }

    // Value: protects=1101 #11 #13 no free car — a paid car after the license, then one normal and one item race end chapter 3; fails_when=the dealer grants a free car, a pre-license purchase counts, or the race kinds are not distinguished; why_new=chapter 3 reorder; seam=none; no_claim=garage UI
    @Test
    void paidFirstCarAfterTheLicenseThenANormalAndAnItemRaceFinishChapterThree() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='RECEIVE_FIRST_VEHICLE' WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO player_driving_licenses(player_id) VALUES (?)", playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at) VALUES (?,1,3,'GET_DRIVING_LICENSE',now()-interval '30 minutes')", playerId);
        carPurchase("story-early-car", "-1 hour"); // 면허 전에 산 차는 인정하지 않는다
        assertThat(story.get(playerId).currentStep()).isEqualTo("RECEIVE_FIRST_VEHICLE");
        assertThatThrownBy(() -> progression.receiveFirstVehicle(playerId)).hasMessageContaining("냥을 내고");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='FIRST_USED_CAR'", Integer.class, playerId)).isZero();

        aiCarSave("story-ai-car"); // 차고 그리기로 만든 AI 차를 냥을 내고 저장
        assertThat(story.get(playerId).currentStep()).isEqualTo("COMPLETE_FIRST_RACE");
        progression.receiveFirstVehicle(playerId); // 늦게 온 매장 확인은 아무 일도 하지 않는다

        progression.completedValidatedRace(playerId, racingResult("silver", "arcade")); // 아이템전 먼저는 일반전으로 안 침
        assertThat(story.get(playerId).currentStep()).isEqualTo("COMPLETE_FIRST_RACE");
        progression.completedValidatedRace(playerId, racingResult("gold", "record"));
        assertThat(story.get(playerId).currentStep()).isEqualTo("COMPLETE_ITEM_RACE");
        progression.completedValidatedRace(playerId, racingResult("silver", "record")); // 일반전 한 판 더는 아이템전이 아님
        assertThat(story.get(playerId).currentStep()).isEqualTo("COMPLETE_ITEM_RACE");
        progression.completedValidatedRace(playerId, racingResult("silver", "arcade"));
        var settled = story.get(playerId);
        assertThat(settled.currentChapter()).isEqualTo(4);
        assertThat(settled.currentStep()).isEqualTo("CONSULT_REALTOR");
        assertThat(settled.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("RECEIVE_FIRST_VEHICLE", "COMPLETE_FIRST_RACE", "COMPLETE_ITEM_RACE");
        assertThat(settled.claimedRewards()).extracting(MainStoryDtos.Reward::code)
                .contains("SEOUL_TREASURE_3").doesNotContain("FIRST_USED_CAR");
    }

    @Test
    void paidDrawnCarCountsAfterLicenseButEarlierPurchasesAndCreditsDoNot() {
        prepareFirstCarStep();
        vehiclePayment("DRAWN_VEHICLE_SAVE", -1200, "-1 hour", null, null);
        vehiclePayment("DRAWN_VEHICLE_SAVE", 1200, "0 seconds", null, null);
        assertThat(story.get(playerId).currentStep()).isEqualTo("RECEIVE_FIRST_VEHICLE");
        assertThatThrownBy(() -> progression.receiveFirstVehicle(playerId)).hasMessageContaining("냥을 내고");

        vehiclePayment("DRAWN_VEHICLE_SAVE", -1200, "0 seconds", null, null);
        assertThat(story.get(playerId).currentStep()).isEqualTo("COMPLETE_FIRST_RACE");
        progression.receiveFirstVehicle(playerId);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_step_completions WHERE player_id=? AND step_code='RECEIVE_FIRST_VEHICLE'", Integer.class, playerId)).isEqualTo(1);
    }

    @Test
    void vehicleMarketPaymentRequiresTheSameTradeBuyerAndOperation() {
        prepareFirstCarStep();
        // 옷·가구 등 다른 거래소 구매에는 차량 거래 증거가 없다.
        vehiclePayment("MARKET_BUY", -100, "0 seconds", null, null);
        assertThat(story.get(playerId).currentStep()).isEqualTo("RECEIVE_FIRST_VEHICLE");

        UUID account = UUID.randomUUID(), seller = UUID.randomUUID(), asset = UUID.randomUUID();
        UUID listing = UUID.randomUUID(), trade = UUID.randomUUID(), op = operation("MARKET_VEHICLE_BUY", "story-market-car");
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)", seller, account, "seller" + seller.toString().substring(0, 6));
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,creator_player_id,lifecycle_status,tradable) VALUES (?,'VEHICLE',?,?,'ACTIVE',true)", asset, playerId, seller);
        jdbc.update("INSERT INTO vehicle_listings(id,vehicle_asset_id,seller_player_id,price,status,sold_at) VALUES (?,?,?,100,'SOLD',now())", listing, asset, seller);
        // 초기 구매자가 현재 플레이어와 다르면 인정하지 않는다.
        jdbc.update("INSERT INTO vehicle_trades(id,listing_id,vehicle_asset_id,buyer_player_id,seller_player_id,listing_version,price,seller_earnings,platform_fee,fee_bps,business_operation_id) VALUES (?,?,?,?,?,1,100,100,0,0,?)", trade, listing, asset, accountPlayer(), seller, op);
        vehiclePayment("MARKET_BUY", -100, "0 seconds", trade, op);
        assertThat(story.get(playerId).currentStep()).isEqualTo("RECEIVE_FIRST_VEHICLE");

        UUID unrelatedOperation = operation("MARKET_VEHICLE_BUY", "story-unrelated-market");
        jdbc.update("UPDATE vehicle_trades SET buyer_player_id=?,business_operation_id=? WHERE id=?", playerId, unrelatedOperation, trade);
        assertThat(story.get(playerId).currentStep()).isEqualTo("RECEIVE_FIRST_VEHICLE");
        jdbc.update("UPDATE vehicle_trades SET business_operation_id=? WHERE id=?", op, trade);
        assertThat(story.get(playerId).currentStep()).isEqualTo("COMPLETE_FIRST_RACE");
    }

    private UUID accountPlayer() {
        UUID account = UUID.randomUUID(), other = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)", other, account, "other" + other.toString().substring(0, 6));
        return other;
    }

    private void prepareFirstCarStep() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='RECEIVE_FIRST_VEHICLE' WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO player_driving_licenses(player_id) VALUES (?)", playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at) VALUES (?,1,3,'GET_DRIVING_LICENSE',now()-interval '30 minutes')", playerId);
    }

    private void vehiclePayment(String reason, long amount, String age, UUID reasonId, UUID operationId) {
        UUID op = operationId == null ? operation(reason, UUID.randomUUID().toString()) : operationId;
        jdbc.update("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,created_at)
                VALUES (?,?,?,0,?,?,?,now()+(?::interval))
                """, UUID.randomUUID(), playerId, amount, reason, reasonId == null ? op : reasonId, op, age);
    }

    @Test
    void firstCarMigrationRestartsTheOldWalkAndSendsParkedSaversToBuyACar() throws Exception {
        String sql = new String(new org.springframework.core.io.ClassPathResource(
                "db/migration/V20261101035859__first_car_seven_spot_walk.sql").getInputStream().readAllBytes(),
                java.nio.charset.StandardCharsets.UTF_8);
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='WALKING_CHALLENGE' WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code) VALUES (?,1,3,'WALKING_START'),(?,1,3,'SELL_AT_BOOTH')", playerId, playerId);
        jdbc.execute(sql);
        assertThat(story.get(playerId).completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("SELL_AT_BOOTH").doesNotContain("WALKING_START");
        for (String parked : new String[] { "SAVE_FOR_FIRST_CAR", "COMPLETE_FIRST_RACE" }) {
            jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step=? WHERE player_id=?", parked, playerId);
            jdbc.execute(sql);
            assertThat(jdbc.queryForObject("SELECT current_step FROM main_story_progress WHERE player_id=?", String.class, playerId))
                    .as(parked).isEqualTo("RECEIVE_FIRST_VEHICLE");
        }
    }

    // Value: protects=accounts parked on the 10-29 chapter-3 farm steps resume them in chapter 2 and still reach the walking race; fails_when=the migration leaves them in chapter 3 or touches other chapter-3 players; why_new=the chapter-3 farm handling in reconcile was removed; seam=migration SQL + reconcile; no_claim=reward amounts
    @Test
    void legacyFarmMigrationsFinishByReturningHarvestAndSaleToChapterThree() throws Exception {
        String sql = new String(new org.springframework.core.io.ClassPathResource(
                "db/migration/V20261102151248__legacy_farm_steps_back_to_chapter_two.sql").getInputStream().readAllBytes(),
                java.nio.charset.StandardCharsets.UTF_8);
        String reordered = new String(new org.springframework.core.io.ClassPathResource(
                "db/migration/V20261103134425__preserve_legacy_auto_move_unlock.sql").getInputStream().readAllBytes(),
                java.nio.charset.StandardCharsets.UTF_8);
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='FARM_HARVEST' WHERE player_id=?", playerId);
        jdbc.execute(sql);
        assertThat(jdbc.queryForObject("SELECT current_chapter FROM main_story_progress WHERE player_id=?", Integer.class, playerId)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT current_step FROM main_story_progress WHERE player_id=?", String.class, playerId)).isEqualTo("FARM_HARVEST");
        jdbc.execute(reordered);
        assertThat(jdbc.queryForObject("SELECT current_chapter FROM main_story_progress WHERE player_id=?", Integer.class, playerId)).isEqualTo(3);

        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='SELL_AT_BOOTH',started_at=now()-interval '1 hour' WHERE player_id=?", playerId);
        jdbc.update("""
                INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at)
                VALUES (?,1,2,'TRY_FISHING',now()-interval '10 minutes'),(?,1,3,'FARM_HARVEST',now()-interval '1 minute')
                """, playerId, playerId);
        jdbc.execute(sql);
        jdbc.execute(reordered);
        var sale = story.get(playerId);
        assertThat(sale.currentChapter()).isEqualTo(3);
        assertThat(sale.currentStep()).isEqualTo("SELL_AT_BOOTH");
        assertThat(jdbc.queryForObject("SELECT chapter FROM main_story_step_completions WHERE player_id=? AND step_code='FARM_HARVEST'",
                Integer.class, playerId)).isEqualTo(2);

        UUID crop = jdbc.queryForObject("SELECT id FROM item_definitions ORDER BY code LIMIT 1", UUID.class);
        UUID harvest = operation("FARM_HARVEST", "legacy-ch3-harvest");
        itemTransaction(crop, 1, "FARM_HARVEST", harvest, "-30 seconds");
        UUID sold = operation("FARM_CROP_SELL", "legacy-ch3-sale");
        itemTransaction(crop, -1, "FARM_CROP_SELL", sold, "1 second");
        reward("FARM_CROP_SELL", sold, sold, 45);
        var walking = story.get(playerId);
        assertThat(walking.currentChapter()).isEqualTo(3);
        assertThat(walking.currentStep()).isEqualTo("WALKING_CHALLENGE");

        // 이미 3장 다른 단계에 있는 진행자는 그대로
        jdbc.execute(sql);
        assertThat(story.get(playerId).currentChapter()).isEqualTo(3);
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
        // 코스 밖에서 끝냄 (위치를 아는데 마당 밖) → 그 판은 불합격
        var outside = progression.startLicenseTest(playerId);
        jdbc.update("UPDATE driving_license_tests SET started_at=now()-interval '70 seconds' WHERE id=?", outside.attemptId());
        positions.put(playerId, 80, -94.5);
        assertThatThrownBy(() -> progression.passLicenseTest(playerId, outside.attemptId())).hasMessageContaining("코스 안에서");
        assertThat(jdbc.queryForObject("SELECT reject_reason FROM driving_license_tests WHERE id=?", String.class, outside.attemptId())).isEqualTo("away");
        // 배포 전환 직후처럼 이 프로세스가 위치를 모름 → "코스 밖" 이 아니라 다시 신고하라는 답 · 판은 OPEN 그대로
        positions.put(playerId, 47.5, -99);
        second = progression.startLicenseTest(playerId);
        var finished = second;
        jdbc.update("UPDATE driving_license_tests SET started_at=now()-interval '100 seconds' WHERE id=?", finished.attemptId());
        positions.clear(playerId);
        assertThatThrownBy(() -> progression.passLicenseTest(playerId, finished.attemptId()))
                .isInstanceOfSatisfying(com.ssafy.seoulisland.global.error.ApiV1Exception.class,
                        e -> assertThat(e.details()).containsEntry("retry", "island_position"));
        assertThat(jdbc.queryForObject("SELECT status FROM driving_license_tests WHERE id=?", String.class, finished.attemptId())).isEqualTo("OPEN");
        // 섬에 다시 붙어 종료선 바로 뒤 위치가 오면 같은 판으로 합격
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
        // 가구 배치는 필수가 아니다 (2번작업 5단계): 대출 구매 뒤 바로 상환
        assertThat(story.get(playerId).currentStep()).isEqualTo("REPAY_STORY_LOAN");
        UUID repay = operation("LOAN_REPAY", "story-repay-" + storyLoan);
        jdbc.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES (?,?, -1,0,'LOAN_REPAY',?,?)",
                UUID.randomUUID(), playerId, storyLoan, repay);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_TEAM_SPORT");
    }

    @Test
    void phaseFourAcceptsQualifiedMortgageForAHomeBoughtBeforeTheChapter() {
        UUID home = ownedHome();
        UUID loan = mortgage(home, 100, true);
        jdbc.update("UPDATE loans SET created_at=now()-interval '1 day' WHERE id=?", loan);
        jdbc.update("UPDATE coin_transactions SET created_at=now()-interval '1 day' WHERE business_operation_id=(SELECT business_operation_id FROM loans WHERE id=?)", loan);
        jdbc.update("UPDATE main_story_progress SET current_chapter=4,current_step='BUY_FIRST_HOME',started_at=now() WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code) VALUES (?,1,4,'CONSULT_REALTOR')", playerId);

        assertThat(story.get(playerId).currentStep()).isEqualTo("REPAY_STORY_LOAN");

        UUID repay = operation("LOAN_REPAY", "preowned-home-repay-" + loan);
        jdbc.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES (?,?, -1,0,'LOAN_REPAY',?,?)",
                UUID.randomUUID(), playerId, loan, repay);
        assertThat(story.get(playerId).currentStep()).isEqualTo("TRY_TEAM_SPORT");
    }

    @Test
    void phaseFourDoesNotAcceptAnOldMortgageAfterTheHomeWasReleased() {
        UUID home = ownedHome();
        UUID loan = mortgage(home, 100, true);
        jdbc.update("UPDATE loans SET created_at=now()-interval '1 day' WHERE id=?", loan);
        jdbc.update("UPDATE property_instances SET released_at=now() WHERE owned_asset_id=?", home);
        jdbc.update("UPDATE owned_assets SET lifecycle_status='BURNED' WHERE id=?", home);
        jdbc.update("UPDATE main_story_progress SET current_chapter=4,current_step='BUY_FIRST_HOME',started_at=now() WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code) VALUES (?,1,4,'CONSULT_REALTOR')", playerId);

        assertThat(story.get(playerId).currentStep()).isEqualTo("BUY_FIRST_HOME");
    }

    @Test
    void phaseFourLegacyHomeUsesCashMortgageAndDoesNotMoveLaterChaptersBack() {
        UUID home = ownedHome();
        jdbc.update("UPDATE main_story_progress SET current_chapter=4,current_step='TALK_WITH_AI_NPC' WHERE player_id=?", playerId);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code) VALUES (?,1,4,'BUY_FIRST_HOME')", playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("BUY_FIRST_HOME");
        mortgage(home, 100, true);
        assertThat(story.get(playerId).currentStep()).isEqualTo("REPAY_STORY_LOAN");
        mortgage(home, 100, false);
        assertThat(story.get(playerId).currentStep()).isEqualTo("REPAY_STORY_LOAN");

        jdbc.update("UPDATE main_story_progress SET current_chapter=5,current_step='CREATE_2D_DESIGN' WHERE player_id=?", playerId);
        assertThat(story.get(playerId).currentStep()).isEqualTo("FULFILL_NPC_COMMISSION");
    }

    @Test
    void phaseFourNeedsNoAiConversationAndMovesParkedAccountsToTheDuckboat() {
        // 김싸피 AI 대화 · 집 초대 · 주민 부탁은 4장 필수에서 뺐다: 그 단계에 머물던 계정은 오리배로 넘어간다.
        for (String parked : new String[] { "INVITE_NPC_HOME", "TALK_WITH_AI_NPC" }) {
            jdbc.update("DELETE FROM main_story_step_completions WHERE player_id=?", playerId);
            jdbc.update("UPDATE main_story_progress SET current_chapter=4,current_step=? WHERE player_id=?", parked, playerId);
            jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at) VALUES (?,1,4,'CONSULT_REALTOR',now()-interval '1 hour'),(?,1,4,'BUY_FIRST_HOME',now()-interval '1 hour'),(?,1,4,'PLACE_FIRST_FURNITURE',now()-interval '1 hour'),(?,1,4,'REPAY_STORY_LOAN',now()-interval '1 hour')", playerId, playerId, playerId, playerId);
            assertThat(story.get(playerId).currentStep()).as(parked).isEqualTo("TRY_TEAM_SPORT");
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM npc_ai_turns WHERE player_id=?", Integer.class, playerId)).isZero();
        long coinsBefore = jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId);
        // 주민 부탁은 4장을 넘기지 않는다 (오리배가 필요)
        jdbc.update("INSERT INTO npc_requests(player_id,npc_code,island_day,request_id,kind,goal,state,done_at) VALUES (?,'haechi',1,'story-go','go','gwanghwamun','done',now())", playerId);

        var afterRequest = story.get(playerId);
        assertThat(afterRequest.currentStep()).isEqualTo("TRY_TEAM_SPORT");
        assertThat(afterRequest.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .doesNotContain("BUILD_NPC_AFFECTION", "TALK_WITH_AI_NPC");
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId)).isEqualTo(coinsBefore);
    }

    @Test
    void phaseFiveSkipsAiCreationAndKeepsEarlierRewards() {
        // 2D 그림 · AI 3D 변환 · 작품 사용 단계에 머문 계정은 주민 의뢰부터 이어 간다. 받은 보상은 회수하지 않는다.
        int claimsBefore = jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=?", Integer.class, playerId);
        long coinsBefore = balance();
        for (String parked : new String[] { "CREATE_2D_DESIGN", "AI_3D_TRANSFORM", "USE_CREATION" }) {
            jdbc.update("UPDATE main_story_progress SET current_chapter=5,current_step=? WHERE player_id=?", parked, playerId);
            assertThat(story.get(playerId).currentStep()).as(parked).isEqualTo("FULFILL_NPC_COMMISSION");
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=?", Integer.class, playerId)).isEqualTo(claimsBefore);
        assertThat(balance()).isEqualTo(coinsBefore);
        jdbc.update("INSERT INTO npc_requests(player_id,npc_code,island_day,request_id,kind,goal,state,done_at) VALUES (?,'remi',1,'story-deliver','deliver','flower','done',now())", playerId);
        assertThat(story.get(playerId).currentChapter()).isEqualTo(6);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM generation_jobs WHERE requester_player_id=?", Integer.class, playerId)).isZero();
    }

    @Test
    void removedStepMigrationMovesParkedAccountsWithoutTouchingRewards() throws Exception {
        String sql = new String(new org.springframework.core.io.ClassPathResource(
                "db/migration/V20261031023140__skip_removed_ai_story_steps.sql").getInputStream().readAllBytes(),
                java.nio.charset.StandardCharsets.UTF_8);
        String[][] cases = {
                { "1", "FIRST_DOODLE", "SUBWAY_RIDE" },
                { "4", "TALK_WITH_AI_NPC", "BUILD_NPC_AFFECTION" },
                { "5", "AI_3D_TRANSFORM", "FULFILL_NPC_COMMISSION" },
                { "5", "USE_CREATION", "FULFILL_NPC_COMMISSION" } };
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code) VALUES (?,1,4,'REPAY_STORY_LOAN')", playerId);
        long coinsBefore = balance();
        for (String[] c : cases) {
            jdbc.update("UPDATE main_story_progress SET current_chapter=?,current_step=? WHERE player_id=?", Integer.parseInt(c[0]), c[1], playerId);
            jdbc.execute(sql);
            assertThat(jdbc.queryForObject("SELECT current_step FROM main_story_progress WHERE player_id=?", String.class, playerId))
                    .as(c[1]).isEqualTo(c[2]);
        }
        // 상환 기록이 없는 4장 예전 진행자는 그대로 두고 reconcile 의 대출 경로 이전에 맡긴다.
        jdbc.update("DELETE FROM main_story_step_completions WHERE player_id=? AND step_code='REPAY_STORY_LOAN'", playerId);
        jdbc.update("UPDATE main_story_progress SET current_chapter=4,current_step='TALK_WITH_AI_NPC' WHERE player_id=?", playerId);
        jdbc.execute(sql);
        assertThat(jdbc.queryForObject("SELECT current_step FROM main_story_progress WHERE player_id=?", String.class, playerId))
                .isEqualTo("TALK_WITH_AI_NPC");
        assertThat(balance()).isEqualTo(coinsBefore);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=?", Integer.class, playerId)).isZero();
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
    void chipSlotAlsoCompletesTheOptionalCasinoMissionExactlyOnce() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,current_step='WALKING_CHALLENGE' WHERE player_id=?",playerId);
        assertThat(story.get(playerId).sideMissions()).singleElement().satisfies(mission->assertThat(mission.status()).isEqualTo("AVAILABLE"));
        UUID op=operation("CASINO_CHIP_SPIN","chip-casino-mission");
        jdbc.update("INSERT INTO casino_chip_spins(id,player_id,business_operation_id,reel_a,reel_b,reel_c,wager,payout,chip_balance_after) VALUES (?,?,?,1,2,3,1,0,0)",
                UUID.randomUUID(),playerId,op);
        assertThat(story.get(playerId).sideMissions()).singleElement().satisfies(mission->assertThat(mission.status()).isEqualTo("COMPLETED"));
        story.get(playerId);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?",Long.class,playerId)).isEqualTo(250);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='SIDE_CASINO_BONUS'",Long.class,playerId)).isEqualTo(1);
    }

    @Test
    void reconciliationQueriesForLaterPhasesRunAgainstPostgres() {
        for (int chapter : new int[] { 3, 4, 5, 6 }) {
            jdbc.update("UPDATE main_story_progress SET current_chapter=?,current_step=? WHERE player_id=?",
                    chapter, chapter == 3 ? "GET_DRIVING_LICENSE" : chapter == 4 ? "BUY_FIRST_HOME" : chapter == 5 ? "CREATE_2D_DESIGN" : "COMBINE_CLUES", playerId);
            assertThat(story.get(playerId).currentChapter()).isEqualTo(chapter);
        }
    }

    private UUID operation(String type, String key) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,?,?,repeat('0',64),'COMMITTED')",
                id, playerId, type, key);
        return id;
    }

    private UUID racingResult(String tier) { return racingResult(tier, "record"); }

    private UUID racingResult(String tier, String mode) {
        UUID raceId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO racing_results(id,player_id,race_id,idempotency_key,request_hash,tier,car_id,car_key,stats,
                  map_id,laps,ai_count,dnf,finish_rank,finish_time,best_lap_time,lap_times,response_json,created_at,mode)
                VALUES (?,?,?, ?,repeat('0',64),?, 'story-car','default',CAST('{}' AS jsonb),
                  'story-map',2,5,false,1,60,30,CAST('[30,30]' AS jsonb),CAST('{}' AS jsonb),now(),?)
                """, UUID.randomUUID(), playerId, raceId, "story-race-" + raceId, tier, mode);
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

    private void aiCarSave(String key) {
        UUID op = operation("VEHICLE_SAVE", key);
        jdbc.update("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id)
                VALUES (?,?,-1200,0,'VEHICLE_SAVE',?,?)
                """, UUID.randomUUID(), playerId, op, op);
    }

    private void carPurchase(String key, String age) {
        UUID op = operation("VEHICLE_MODEL_PURCHASE", key);
        jdbc.update("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,created_at)
                VALUES (?,?,-10,0,'VEHICLE_MODEL_PURCHASE',?,?,now()+(?::interval))
                """, UUID.randomUUID(), playerId, op, op, age);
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
