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

/**
 * 옛 김싸피 메인 스토리에서 남은 것 (2026-11-06 진행 삭제 2단계): 여섯 장 스냅샷 · 가입 등록 · 장소 발견 · 지도 탐험,
 * 이미 보낸 서울시청 지원금 메일 받기, 운전면허 시험, 옛 단계 이전 마이그레이션. 단계를 넘기는 진행 테스트는 진행과 함께 지웠다.
 */
@SpringBootTest(properties = "app.casino.enabled=true")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.context.annotation.Import(FakeIslandPositions.Config.class)
class MainStorySixPhasePostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired DrivingLicenseService licenses;
    @Autowired PlaceDiscoveryService discoveries;
    @Autowired FakeIslandPositions positions;
    @Autowired MailService mail;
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
                .containsExactly("서울 상경", "첫 자동차", "먹고살기", "서울 정착", "이웃의 부탁", "석촌호수 산책");
        assertThat(first.phases()).extracting(MainStoryDtos.Phase::status)
                .containsExactly("ACTIVE", "LOCKED", "LOCKED", "LOCKED", "LOCKED", "LOCKED");
        // 섬에는 잠긴 콘텐츠가 없다 (2026-11-05): 1단계부터 모두 열림
        assertThat(first.unlockedContent()).containsAll(MainStoryService.ALL_CONTENT)
                .contains("MAIN_STORY", "KIMSSAFY", "MAP", "RACING", "PROPERTY", "AI_CREATION", "FISHING", "FARMING");

        jdbc.update("UPDATE main_story_progress SET current_chapter=5,current_step='CREATE_2D_DESIGN' WHERE player_id=?", playerId);
        var fifth = story.get(playerId);
        assertThat(fifth.unlockedContent()).containsAll(MainStoryService.ALL_CONTENT);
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
    void cityHallListsEachPendingFundAsASlotAndClaimsThemOneByOne() {
        // 2026-11-06 전에 보낸 서울 정착 지원금 · 생활 정착 지원금 메일 (스토리는 더 보내지 않는다) 을 안 받은 채 민원실에 한 번에 감
        legacyFarmStarterFundMail();
        legacyArrivalBonusMail();
        jdbc.update("UPDATE players SET coin_balance=10 WHERE id=?", playerId);
        long fish = balance();
        @SuppressWarnings("unchecked")
        var items = (java.util.List<java.util.Map<String, Object>>) mail.cityHallPending(playerId).get("items");
        assertThat(items).extracting(i -> i.get("code")).containsExactlyInAnyOrder("FARM_STARTER_FUND", "SEOUL_ARRIVAL_BONUS");
        assertThat(items).anySatisfy(i -> assertThat(i).containsEntry("code", "FARM_STARTER_FUND").containsEntry("coins", 520L));
        assertThat(items).anySatisfy(i -> assertThat(i).containsEntry("code", "SEOUL_ARRIVAL_BONUS").containsEntry("coins", 1_000L));
        long farmMail = (Long) items.stream().filter(i -> "FARM_STARTER_FUND".equals(i.get("code"))).findFirst().orElseThrow().get("id");
        long arrivalMail = (Long) items.stream().filter(i -> "SEOUL_ARRIVAL_BONUS".equals(i.get("code"))).findFirst().orElseThrow().get("id");
        assertThat(mail.claimAtCityHall(playerId, farmMail).get("coins")).as("고른 슬롯만").isEqualTo(520L);
        assertThat(balance()).isEqualTo(fish + 520);
        assertThatThrownBy(() -> mail.claimAtCityHall(playerId, farmMail)).isInstanceOf(ApiProblem.class)
                .satisfies(e -> assertThat(((ApiProblem) e).code()).isEqualTo("CITY_HALL_NOTHING"));
        assertThat(mail.cityHallPending(playerId).toString()).contains("SEOUL_ARRIVAL_BONUS").doesNotContain("FARM_STARTER_FUND");
        mail.claimAtCityHall(playerId, arrivalMail);
        assertThat(balance()).isEqualTo(fish + 520 + 1_000);
        assertThat(mail.cityHallPending(playerId).get("items")).asList().isEmpty();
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
        // 화랑대 철도공원 · 스타벅스 DT 를 섬에서 빼 (V20261105080053) 46 → 43
        assertThat(count).isGreaterThanOrEqualTo(43);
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

    private long balance() {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId);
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
        assertThat(jdbc.queryForObject("SELECT current_chapter FROM main_story_progress WHERE player_id=?", Integer.class, playerId)).isEqualTo(3);
        assertThat(jdbc.queryForObject("SELECT chapter FROM main_story_step_completions WHERE player_id=? AND step_code='FARM_HARVEST'",
                Integer.class, playerId)).isEqualTo(2);
        // 2026-11-06 부터 스냅샷은 단계를 넘기지 않는다: 마이그레이션이 옮겨 둔 자리 그대로
        var parked = story.get(playerId);
        assertThat(parked.currentChapter()).isEqualTo(3);
        assertThat(parked.currentStep()).isEqualTo("SELL_AT_BOOTH");
    }

    @Test
    void drivingLicenseNeedsAServerIssuedTestFinishedInTheYardWhileDriving() {
        jdbc.update("UPDATE main_story_progress SET current_chapter=2,current_step='GET_DRIVING_LICENSE' WHERE player_id=?", playerId);
        assertThatThrownBy(() -> licenses.passLicenseTest(playerId, null)).hasMessageContaining("코스를 완주");

        positions.put(playerId, 0, 0);
        assertThatThrownBy(() -> licenses.startLicenseTest(playerId)).hasMessageContaining("출발선");
        positions.put(playerId, 47.5, -99);
        var tooFast = licenses.startLicenseTest(playerId);
        positions.putDriving(playerId, true);
        assertThatThrownBy(() -> licenses.passLicenseTest(playerId, tooFast.attemptId())).hasMessageContaining("다시 달려");
        assertThat(jdbc.queryForObject("SELECT reject_reason FROM driving_license_tests WHERE id=?", String.class, tooFast.attemptId())).isEqualTo("too_fast");
        assertThatThrownBy(() -> licenses.passLicenseTest(playerId, tooFast.attemptId())).hasMessageContaining("이미 끝난");

        var walked = licenses.startLicenseTest(playerId);
        jdbc.update("UPDATE driving_license_tests SET started_at=now()-interval '40 seconds' WHERE id=?", walked.attemptId());
        positions.putDriving(playerId, false);
        assertThatThrownBy(() -> licenses.passLicenseTest(playerId, walked.attemptId())).hasMessageContaining("직접 운전");

        var first = licenses.startLicenseTest(playerId);
        var second = licenses.startLicenseTest(playerId);
        assertThat(jdbc.queryForObject("SELECT status FROM driving_license_tests WHERE id=?", String.class, first.attemptId())).isEqualTo("ABANDONED");
        jdbc.update("UPDATE driving_license_tests SET started_at=now()-interval '70 seconds' WHERE id=?", second.attemptId());
        positions.putDriving(playerId, true);
        // 코스 밖에서 끝냄 (위치를 아는데 마당 밖) → 그 판은 불합격
        var outside = licenses.startLicenseTest(playerId);
        jdbc.update("UPDATE driving_license_tests SET started_at=now()-interval '70 seconds' WHERE id=?", outside.attemptId());
        positions.put(playerId, 80, -94.5);
        assertThatThrownBy(() -> licenses.passLicenseTest(playerId, outside.attemptId())).hasMessageContaining("코스 안에서");
        assertThat(jdbc.queryForObject("SELECT reject_reason FROM driving_license_tests WHERE id=?", String.class, outside.attemptId())).isEqualTo("away");
        // 배포 전환 직후처럼 이 프로세스가 위치를 모름 → "코스 밖" 이 아니라 다시 신고하라는 답 · 판은 OPEN 그대로
        positions.put(playerId, 47.5, -99);
        second = licenses.startLicenseTest(playerId);
        var finished = second;
        jdbc.update("UPDATE driving_license_tests SET started_at=now()-interval '100 seconds' WHERE id=?", finished.attemptId());
        positions.clear(playerId);
        assertThatThrownBy(() -> licenses.passLicenseTest(playerId, finished.attemptId()))
                .isInstanceOfSatisfying(com.ssafy.seoulisland.global.error.ApiV1Exception.class,
                        e -> assertThat(e.details()).containsEntry("retry", "island_position"));
        assertThat(jdbc.queryForObject("SELECT status FROM driving_license_tests WHERE id=?", String.class, finished.attemptId())).isEqualTo("OPEN");
        // 섬에 다시 붙어 종료선 바로 뒤 위치가 오면 같은 판으로 합격
        positions.put(playerId, 43.4, -94.5);
        licenses.passLicenseTest(playerId, second.attemptId());
        licenses.passLicenseTest(playerId, second.attemptId()); // 응답을 못 받고 다시 보낸 신고

        assertThat(jdbc.queryForObject("SELECT count(*) FROM driving_license_tests WHERE player_id=? AND status='PASSED'", Integer.class, playerId)).isOne();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_driving_licenses WHERE player_id=?", Integer.class, playerId)).isEqualTo(1);
        // 면허는 메인 스토리와 상관없다: 옛 면허 단계에 있던 계정도 단계는 그대로 (편지 '박문기 면허'는 PASSED 판을 읽는다)
        var after = story.get(playerId);
        assertThat(after.currentStep()).isEqualTo("GET_DRIVING_LICENSE");
        assertThat(after.completedSteps()).isEmpty();
        positions.putDriving(playerId, false);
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
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code<>'FARM_STARTER_FUND'", Integer.class, playerId)).isZero();
    }

    /** 2026-11-06 전에 보낸 생활 정착 지원금 메일 (민원실 받기 경로는 그대로 남음) */
    private void legacyFarmStarterFundMail() {
        UUID op = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?, 'SEED', ?, ?, 'COMMITTED')",
                op, playerId, "legacy-fund-" + op, "0".repeat(64));
        mail.sendCoins(playerId, com.ssafy.seoulisland.mail.MailService.Kind.STORY_REWARD, "🌱 생활 정착 지원금 520냥", "예전 지원금",
                java.util.Map.of(), com.ssafy.seoulisland.mail.MailService.STARTER_FUND_KEY, 520, "MAIN_STORY_REWARD", op);
    }

    /** 2026-11-06 전에 보낸 서울 정착 지원금 메일 (민원실 받기 경로는 그대로 남음) */
    private void legacyArrivalBonusMail() {
        UUID op = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?, 'SEED', ?, ?, 'COMMITTED')",
                op, playerId, "legacy-arrival-" + op, "0".repeat(64));
        mail.sendCoins(playerId, com.ssafy.seoulisland.mail.MailService.Kind.STORY_REWARD, "🏛️ 서울 정착 지원금 1,000냥", "예전 지원금",
                java.util.Map.of(), com.ssafy.seoulisland.mail.MailService.ARRIVAL_BONUS_KEY, 1_000, "MAIN_STORY_REWARD", op);
    }
}
