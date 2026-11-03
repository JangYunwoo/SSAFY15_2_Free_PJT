package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import com.ssafy.seoulisland.story.StoryProgressionService;
import com.ssafy.seoulisland.story.PlaceDiscoveryService;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminMainStoryApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired StoryProgressionService storyProgression;
    @Autowired PlaceDiscoveryService placeDiscovery;

    private ApiClient api() { return new ApiClient(port); }
    private AdminFixtures fx() { return new AdminFixtures(api(), jdbc); }

    @Test
    void detailAndRestartFromReachedChapter() {
        Who admin = fx().admin();
        Who target = fx().member();
        prepareAtChapterSix(target.playerId());
        Instant oldStartedAt = jdbc.queryForObject("SELECT started_at FROM main_story_progress WHERE player_id=?",
                Timestamp.class, target.playerId()).toInstant();

        Res detail = api().send("GET", "/api/v1/admin/players/" + target.playerId(), null, admin.cookie());
        assertThat(detail.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        Map<String, Object> before = (Map<String, Object>) detail.body().get("mainStory");
        assertThat(before).containsEntry("currentChapter", 6).containsEntry("currentStep", "COMBINE_CLUES")
                .containsEntry("status", "PAUSED").containsEntry("maxReachedChapter", 6);

        Res restarted = fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/main-story/restart",
                Map.of("chapter", 3, "reason", "3차 자동차 흐름 QA 재검증"));
        assertThat(restarted.status()).isEqualTo(200);
        assertThat(restarted.body()).containsEntry("selectedChapter", 3)
                .containsEntry("deletedStepCompletions", 3).containsEntry("deletedAcknowledgements", 3)
                .containsEntry("deletedCompletionRecords", 6);

        Map<String, Object> progress = jdbc.queryForMap("""
                SELECT status,current_chapter,current_step,max_reached_chapter,consecutive_failures,assist_level,started_at,completed_at
                  FROM main_story_progress WHERE player_id=?
                """, target.playerId());
        assertThat(progress).containsEntry("status", "ACTIVE").containsEntry("current_chapter", 3)
                .containsEntry("current_step", "WALKING_CHALLENGE").containsEntry("max_reached_chapter", 6)
                .containsEntry("consecutive_failures", 0).containsEntry("assist_level", 0)
                .containsEntry("completed_at", null);
        assertThat(((Timestamp) progress.get("started_at")).toInstant()).isAfter(oldStartedAt);
        assertThat(jdbc.queryForList("SELECT chapter FROM main_story_step_completions WHERE player_id=? ORDER BY chapter",
                Integer.class, target.playerId())).containsExactly(2);
        assertThat(jdbc.queryForList("SELECT chapter FROM main_story_completion_acknowledgements WHERE player_id=? ORDER BY chapter",
                Integer.class, target.playerId())).containsExactly(2);

        Map<String, Object> audit = jdbc.queryForMap("SELECT action,target_id,reason,payload::text payload FROM admin_actions WHERE admin_player_id=?",
                admin.playerId());
        assertThat(audit).containsEntry("action", "MAIN_STORY_RESTART")
                .containsEntry("target_id", target.playerId().toString()).containsEntry("reason", "3차 자동차 흐름 QA 재검증");
        assertThat((String) audit.get("payload")).contains("previousState", "selectedChapter", "deletedCompletionRecords");
    }

    @Test
    void jumpsToUnreachedChapterTogglesStatusAndRequiresAdmin() {
        Who admin = fx().admin();
        Who member = fx().member();
        Who target = fx().member();
        jdbc.update("UPDATE main_story_progress SET current_chapter=3,max_reached_chapter=3,current_step='WALKING_CHALLENGE' WHERE player_id=?",
                target.playerId());
        String path = "/api/v1/admin/players/" + target.playerId() + "/main-story/restart";

        assertThat(fx().call(member, "POST", path, Map.of("chapter", 2, "reason", "권한 검사")).status()).isEqualTo(403);
        String statusPath = "/api/v1/admin/players/" + target.playerId() + "/main-story/status";
        assertThat(fx().call(member, "PUT", statusPath, Map.of("active", false, "reason", "권한 검사")).status()).isEqualTo(403);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE target_id=?", Long.class,
                target.playerId().toString())).isZero();

        // 아직 도달하지 않은 차수도 관리자가 바로 켬 · 도달 최고 차수도 올라감
        Res future = fx().call(admin, "POST", path, Map.of("chapter", 5, "reason", "5차 QA"));
        assertThat(future.status()).isEqualTo(200);
        assertThat(jdbc.queryForMap("SELECT current_chapter,current_step,max_reached_chapter,status FROM main_story_progress WHERE player_id=?",
                target.playerId())).containsEntry("current_chapter", 5).containsEntry("current_step", "FULFILL_NPC_COMMISSION")
                .containsEntry("max_reached_chapter", 5).containsEntry("status", "ACTIVE");

        // 6차까지 모두 켜면(chapter 7) 전체 완료 · 다시 2차를 끄면 2차 처음으로
        assertThat(fx().call(admin, "POST", path, Map.of("chapter", 7, "reason", "전부 켜기")).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_treasures WHERE player_id=?", Long.class, target.playerId()))
                .as("깬 차수 보물이 채워져야 6장 단서 조합이 막히지 않음").isEqualTo(6L);
        assertThat(jdbc.queryForMap("SELECT current_chapter,status,max_reached_chapter FROM main_story_progress WHERE player_id=?",
                target.playerId())).containsEntry("current_chapter", 6).containsEntry("status", "COMPLETED").containsEntry("max_reached_chapter", 6);
        assertThat(fx().call(admin, "POST", path, Map.of("chapter", 2, "reason", "2차 끄기")).status()).isEqualTo(200);
        assertThat(jdbc.queryForMap("SELECT current_chapter,current_step,status FROM main_story_progress WHERE player_id=?",
                target.playerId())).containsEntry("current_chapter", 2).containsEntry("current_step", "RIDE_TO_BORI").containsEntry("status", "ACTIVE");
        assertThat(fx().call(admin, "POST", path, Map.of("chapter", 8, "reason", "범위 밖")).status()).isEqualTo(400);

        // 메인 미션 끄기 · 켜기
        assertThat(fx().call(admin, "PUT", statusPath, Map.of("active", false, "reason", "미션 끄기")).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT status FROM main_story_progress WHERE player_id=?", String.class, target.playerId())).isEqualTo("PAUSED");
        assertThat(fx().call(admin, "PUT", statusPath, Map.of("active", true, "reason", "미션 켜기")).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT status FROM main_story_progress WHERE player_id=?", String.class, target.playerId())).isEqualTo("ACTIVE");
        assertThat(fx().call(admin, "PUT", statusPath, Map.of("active", true)).status()).isEqualTo(400);
    }

    @Test
    void preservesRewardsAndAssets() {
        Who admin = fx().admin();
        Who target = fx().member();
        prepareAtChapterSix(target.playerId());
        UUID vehicle = insertAsset(target.playerId(), "VEHICLE");
        UUID home = insertAsset(target.playerId(), "PROPERTY");
        UUID operation = UUID.randomUUID();
        jdbc.update("UPDATE players SET coin_balance=7777 WHERE id=?", target.playerId());
        jdbc.update("INSERT INTO player_treasures(player_id,treasure_code,story_chapter) VALUES (?,'QA_TREASURE',3)", target.playerId());
        jdbc.update("INSERT INTO player_driving_licenses(player_id) VALUES (?)", target.playerId());
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,'MAIN_STORY_REWARD','qa-preserve',repeat('0',64),'COMMITTED')",
                operation, target.playerId());
        jdbc.update("INSERT INTO main_story_reward_claims(player_id,reward_code,reward_type,owned_asset_id,business_operation_id) VALUES (?,'QA_VEHICLE','VEHICLE',?,?)",
                target.playerId(), vehicle, operation);

        Res restarted = fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/main-story/restart",
                Map.of("chapter", 3, "reason", "보상 자산 보존 검사"));
        assertThat(restarted.status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, target.playerId())).isEqualTo(7777);
        // 이미 받은 보물은 그대로 · 3차 처음으로 켜면 깬 1~2차 보물이 채워짐 (단서 조합이 막히지 않게)
        assertThat(jdbc.queryForList("SELECT treasure_code FROM player_treasures WHERE player_id=?", String.class, target.playerId()))
                .containsExactlyInAnyOrder("QA_TREASURE", "SEOUL_TREASURE_1", "SEOUL_TREASURE_2");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_driving_licenses WHERE player_id=?", Integer.class, target.playerId())).isOne();
        assertThat(jdbc.queryForList("SELECT id FROM owned_assets WHERE id IN (?,?) ORDER BY id", UUID.class, vehicle, home))
                .containsExactlyInAnyOrder(vehicle, home);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='QA_VEHICLE'",
                Integer.class, target.playerId())).isOne();
    }

    @Test
    void chapterOneRestartResetsExplorationToInitialPlace() {
        Who admin = fx().admin();
        Who target = fx().member();
        prepareAtChapterSix(target.playerId());
        jdbc.update("INSERT INTO player_place_discoveries(player_id,place_code,discovery_source) VALUES (?,'gyeongbok','VISIT') ON CONFLICT DO NOTHING",
                target.playerId());
        jdbc.update("INSERT INTO player_map_exploration_cells(player_id,cell_x,cell_z) VALUES (?,3,4) ON CONFLICT DO NOTHING",
                target.playerId());

        Res restarted = fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/main-story/restart",
                Map.of("chapter", 1, "reason", "1차 탐험 재검증"));
        assertThat(restarted.status()).isEqualTo(200);
        assertThat(jdbc.queryForList("SELECT place_code FROM player_place_discoveries WHERE player_id=?", String.class,
                target.playerId())).containsExactly("gwanghwamun");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_map_exploration_cells WHERE player_id=?", Integer.class,
                target.playerId())).isZero();
    }

    // Value: protects=Each chapter restarts at its required first step; fails_when=the chapter-step mapping is missing or changed; why_new=existing tests cover chapters 1 and 3 only; seam=none; no_claim=none beyond protects
    @Test
    void everyReachedChapterRestartsAtItsRequiredFirstStep() {
        Who admin = fx().admin();
        Who target = fx().member();
        prepareAtChapterSix(target.playerId());
        Map<Integer, String> expected = Map.of(
                1, "ARRIVE_GWANGHWAMUN",
                2, "RIDE_TO_BORI",
                3, "WALKING_CHALLENGE",
                4, "CONSULT_REALTOR",
                5, "FULFILL_NPC_COMMISSION",
                6, "COMBINE_CLUES");

        expected.forEach((chapter, step) -> {
            Res restarted = fx().call(admin, "POST",
                    "/api/v1/admin/players/" + target.playerId() + "/main-story/restart",
                    Map.of("chapter", chapter, "reason", chapter + "차 시작 단계 검증"));
            assertThat(restarted.status()).isEqualTo(200);
            assertThat(jdbc.queryForMap("SELECT current_chapter,current_step FROM main_story_progress WHERE player_id=?",
                    target.playerId())).containsEntry("current_chapter", chapter).containsEntry("current_step", step);
        });
    }

    // Value: protects=Restart rejects invalid chapter/reason and missing progress; fails_when=request validation or not-found handling is removed; why_new=existing tests cover only future reached-chapter validation; seam=none; no_claim=none beyond protects
    @Test
    void rejectsInvalidRequestsAndMissingProgress() {
        Who admin = fx().admin();
        Who target = fx().member();
        String path = "/api/v1/admin/players/" + target.playerId() + "/main-story/restart";

        assertThat(fx().call(admin, "POST", path, Map.of("chapter", 0, "reason", "잘못된 차수")).code())
                .isEqualTo("INVALID_STORY_CHAPTER");
        assertThat(fx().call(admin, "POST", path, Map.of("chapter", 1, "reason", "   ")).code())
                .isEqualTo("INVALID_REQUEST");
        assertThat(fx().call(admin, "POST", path, Map.of("chapter", 1, "reason", "x".repeat(501))).code())
                .isEqualTo("INVALID_REQUEST");

        jdbc.update("DELETE FROM main_story_progress WHERE player_id=?", target.playerId());
        Res missing = fx().call(admin, "POST", path, Map.of("chapter", 1, "reason", "진행 기록 없음"));
        assertThat(missing.status()).isEqualTo(404);
        assertThat(missing.code()).isEqualTo("MAIN_STORY_NOT_FOUND");
    }

    // Value: protects=Activities before restart cannot complete the new mission; fails_when=reconcile ignores the new started_at cutoff; why_new=existing test checks timestamp replacement but not its behavioral effect; seam=none; no_claim=only delivery evidence is exercised
    @Test
    void evidenceFromBeforeRestartDoesNotCompleteNewMission() {
        Who admin = fx().admin();
        Who target = fx().member();
        prepareAtChapterSix(target.playerId());
        jdbc.update("""
                INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at)
                VALUES (?,1,1,'QA_PRIOR_CHAPTER',now()-interval '2 minutes')
                """, target.playerId());
        UUID run = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO quest_runs(id,player_id,quest_definition_id,attempt_no,status,current_count,target_count,reward_coins_snapshot,content_version_id,claimed_at)
                SELECT ?,?,id,1,'CLAIMED',10,10,reward_coins,content_version_id,now()-interval '1 minute'
                  FROM quest_definitions WHERE code='FRUIT_DELIVERY_001'
                """, run, target.playerId());
        jdbc.update("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,created_at)
                VALUES (?,?,100,100,'QUEST_REWARD',?,now()-interval '1 minute')
                """, UUID.randomUUID(), target.playerId(), run);

        Res restarted = fx().call(admin, "POST",
                "/api/v1/admin/players/" + target.playerId() + "/main-story/restart",
                Map.of("chapter", 2, "reason", "이전 활동 기준 시각 검증"));
        assertThat(restarted.status()).isEqualTo(200);

        storyProgression.reconcile(target.playerId());
        assertThat(jdbc.queryForObject("SELECT current_step FROM main_story_progress WHERE player_id=?",
                String.class, target.playerId())).isEqualTo("RIDE_TO_BORI");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_step_completions WHERE player_id=? AND step_code='TRY_DELIVERY'",
                Integer.class, target.playerId())).isZero();
    }

    // Value: protects=Chapter 6 restart ignores old discoveries and still requires viewing the rubber duck; fails_when=the restart cutoff is ignored or revisits bypass the final landmark; why_new=chapter 6 completion moved from discovery count to the rubber-duck interaction; seam=none; no_claim=NPC reveal stands in for physical revisit
    @Test
    void chapterSixRestartRequiresViewingTheRubberDuck() {
        Who admin = fx().admin();
        Who target = fx().member();
        prepareAtChapterSix(target.playerId());
        List<String> places = List.of("gwanghwamun", "gyeongbok", "cheonggye", "namsan", "license", "cardealer");
        places.forEach(place -> jdbc.update("""
                INSERT INTO player_place_discoveries(player_id,place_code,discovery_source,source_ref,discovered_at)
                VALUES (?,?,'VISIT','OLD_ACTIVITY',now()-interval '1 day')
                ON CONFLICT(player_id,place_code) DO UPDATE SET discovered_at=EXCLUDED.discovered_at
                """, target.playerId(), place));

        Res restarted = fx().call(admin, "POST",
                "/api/v1/admin/players/" + target.playerId() + "/main-story/restart",
                Map.of("chapter", 6, "reason", "6차 탐험 기준 시각 검증"));
        assertThat(restarted.status()).isEqualTo(200);
        storyProgression.combineClues(target.playerId());

        storyProgression.reconcile(target.playerId());
        assertThat(jdbc.queryForObject("SELECT status FROM main_story_progress WHERE player_id=?",
                String.class, target.playerId())).isEqualTo("ACTIVE");
        assertThat(jdbc.queryForObject("SELECT current_step FROM main_story_progress WHERE player_id=?",
                String.class, target.playerId())).isEqualTo("CLUE_JAMSIL");

        places.forEach(place -> placeDiscovery.revealFromNpc(target.playerId(), place, "qa-revisit"));
        storyProgression.reconcile(target.playerId());
        assertThat(jdbc.queryForObject("SELECT status FROM main_story_progress WHERE player_id=?",
                String.class, target.playerId())).isEqualTo("ACTIVE");

        storyProgression.viewedRubberDuck(target.playerId());
        assertThat(jdbc.queryForObject("SELECT status FROM main_story_progress WHERE player_id=?",
                String.class, target.playerId())).isEqualTo("COMPLETED");
    }

    // Value: protects=Funnel counts recent non-admin starters per completed step and current step; fails_when=cohort window, admin exclusion or step timing breaks; why_new=funnel endpoint is new; seam=none; no_claim=step order across chapters
    @Test
    void funnelCountsRecentNonAdminStartersByStep() {
        Who admin = fx().admin();
        Who a = fx().member();
        Who b = fx().member();
        Who old = fx().member();
        for (Who w : List.of(admin, a, b, old)) {
            jdbc.update("""
                    UPDATE main_story_progress SET status='ACTIVE',current_chapter=1,current_step='QA_FUNNEL_WAIT',
                           started_at=now()-interval '2 hours',completed_at=NULL WHERE player_id=?
                    """, w.playerId());
            jdbc.update("""
                    INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at)
                    VALUES (?,1,1,'QA_FUNNEL_DONE',now()-interval '1 hour')
                    """, w.playerId());
        }
        jdbc.update("UPDATE main_story_progress SET started_at=now()-interval '40 days' WHERE player_id=?", old.playerId());
        jdbc.update("UPDATE main_story_progress SET current_step='QA_FUNNEL_OTHER' WHERE player_id=?", b.playerId());

        Res res = api().send("GET", "/api/v1/admin/main-story/funnel?days=30", null, admin.cookie());
        assertThat(res.status()).isEqualTo(200);
        assertThat(res.body()).containsEntry("days", 30);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> steps = (List<Map<String, Object>>) res.body().get("steps");
        assertThat(steps).filteredOn(s -> "QA_FUNNEL_DONE".equals(s.get("stepCode"))).singleElement()
                .satisfies(s -> {
                    assertThat(s).containsEntry("chapter", 1).containsEntry("players", 2);
                    assertThat(((Number) s.get("medianMinutes")).doubleValue()).isBetween(59.0, 61.0);
                });
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> waiting = (List<Map<String, Object>>) res.body().get("waiting");
        assertThat(waiting).filteredOn(s -> "QA_FUNNEL_WAIT".equals(s.get("stepCode"))).singleElement()
                .satisfies(s -> {
                    assertThat(s).containsEntry("players", 1);
                    assertThat(((Number) s.get("medianIdleMinutes")).doubleValue()).isBetween(59.0, 61.0);
                });

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> chapters = (List<Map<String, Object>>) res.body().get("chapters");
        assertThat(chapters).hasSizeGreaterThanOrEqualTo(6).first()
                .satisfies(c -> {
                    assertThat(c).containsEntry("chapter", 1);
                    assertThat(((Number) c.get("waiting")).intValue()).isGreaterThanOrEqualTo(2);
                });
        assertThat(res.body()).containsKeys("baseline", "targets").containsEntry("segment", "all");
        @SuppressWarnings("unchecked")
        Map<String, Object> targets = (Map<String, Object>) res.body().get("targets");
        assertThat(targets).containsEntry("prologueMaxMinutes", 45);

        // 픽스처 계정은 방금 가입했으니 '신규' — existing 으로 거르면 아무도 없다
        Res existing = api().send("GET", "/api/v1/admin/main-story/funnel?days=30&segment=existing", null, admin.cookie());
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> existingSteps = (List<Map<String, Object>>) existing.body().get("steps");
        assertThat(existingSteps).noneMatch(s -> "QA_FUNNEL_DONE".equals(s.get("stepCode")));
        assertThat(api().send("GET", "/api/v1/admin/main-story/funnel?days=30&segment=x", null, admin.cookie()).code())
                .isEqualTo("INVALID_SEGMENT");
        assertThat(api().send("GET", "/api/v1/admin/main-story/funnel?days=0", null, admin.cookie()).code())
                .isEqualTo("INVALID_DAYS");
        assertThat(api().send("GET", "/api/v1/admin/main-story/funnel", null, a.cookie()).status()).isEqualTo(403);
    }

    // Value: protects=First-session exit groups players by the last step done and last place before their first session ended; fails_when=session pick, step cut-off at session end, returned flag or place join breaks; why_new=firstSession section is new; seam=none; no_claim=guest sessions
    @Test
    void funnelGroupsFirstSessionExitByLastStepAndPlace() {
        Who admin = fx().admin();
        Who quit = fx().member();       // 첫 단계도 못 끝내고 나감 · 다시 안 옴
        Who progressed = fx().member(); // 첫 세션에 한 단계 끝냄 · 다음 단계는 두 번째 세션 · 다시 옴
        for (Who w : List.of(quit, progressed)) {
            jdbc.update("""
                    UPDATE main_story_progress SET status='ACTIVE',current_chapter=1,current_step='QA_FS_WAIT',
                           started_at=now()-interval '3 hours',completed_at=NULL WHERE player_id=?
                    """, w.playerId());
        }
        UUID quitSession = session(quit, "3 hours", "170 minutes");
        visit(quitSession, quit, "WORLD", null, "175 minutes");
        UUID firstSession = session(progressed, "3 hours", "150 minutes");
        visit(firstSession, progressed, "WORLD", null, "178 minutes");
        visit(firstSession, progressed, "SHOP", "qa_fs_shop", "160 minutes");
        session(progressed, "1 hour", "30 minutes");
        jdbc.update("""
                INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at)
                VALUES (?,1,1,'QA_FS_FIRST',now()-interval '155 minutes'),(?,1,1,'QA_FS_LATER',now()-interval '40 minutes')
                """, progressed.playerId(), progressed.playerId());

        Res res = api().send("GET", "/api/v1/admin/main-story/funnel?days=30", null, admin.cookie());
        assertThat(res.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        Map<String, Object> fs = (Map<String, Object>) res.body().get("firstSession");
        assertThat(((Number) fs.get("players")).intValue()).isGreaterThanOrEqualTo(2);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> bySteps = (List<Map<String, Object>>) fs.get("byLastStep");
        assertThat(bySteps).filteredOn(s -> "QA_FS_FIRST".equals(s.get("stepCode"))).singleElement()
                .satisfies(s -> {
                    assertThat(s).containsEntry("chapter", 1).containsEntry("players", 1).containsEntry("returned", 1);
                    assertThat(((Number) s.get("medianMinutes")).doubleValue()).isBetween(29.0, 31.0);
                });
        assertThat(bySteps).noneMatch(s -> "QA_FS_LATER".equals(s.get("stepCode")));
        assertThat(bySteps).filteredOn(s -> s.get("stepCode") == null).singleElement()
                .satisfies(s -> assertThat(((Number) s.get("players")).intValue()).isGreaterThanOrEqualTo(1));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> byPlace = (List<Map<String, Object>>) fs.get("byLastPlace");
        assertThat(byPlace).filteredOn(p -> "SHOP:qa_fs_shop".equals(p.get("place"))).singleElement()
                .satisfies(p -> assertThat(p).containsEntry("players", 1).containsEntry("returned", 1));
    }

    private UUID session(Who who, String startedAgo, String endedAgo) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO play_sessions(id,instance_id,player_id,started_at,last_seen_at,ended_at,end_reason)
                VALUES (?,?,?,now()-CAST(? AS interval),now()-CAST(? AS interval),now()-CAST(? AS interval),'CLOSE')
                """, id, UUID.randomUUID(), who.playerId(), startedAgo, endedAgo, endedAgo);
        return id;
    }

    private void visit(UUID session, Who who, String kind, String ref, String enteredAgo) {
        jdbc.update("""
                INSERT INTO place_visits(session_id,player_id,place_kind,place_ref,entered_at)
                VALUES (?,?,?,?,now()-CAST(? AS interval))
                """, session, who.playerId(), kind, ref, enteredAgo);
    }

    @Test
    @SuppressWarnings("unchecked")
    void inspectShowsBlockersEvidenceAndNextActionAndMoveIsRewardFreeIdempotentAndAudited() {
        Who admin = fx().admin();
        Who target = fx().member();
        Who member = fx().member();
        UUID id = target.playerId();
        jdbc.update("UPDATE main_story_progress SET status='ACTIVE',current_chapter=2,max_reached_chapter=2,current_step='TRY_FISHING' WHERE player_id=?", id);
        jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code) VALUES (?,1,2,'TRY_DELIVERY'),(?,1,2,'MEET_YUNA'),(?,1,2,'TRY_MINIGAME')",
                id, id, id);
        String inspectPath = "/api/v1/admin/players/" + id + "/main-story/inspect";
        String movePath = "/api/v1/admin/players/" + id + "/main-story/move";
        assertThat(api().send("GET", inspectPath, null, member.cookie()).status()).isEqualTo(403);
        assertThat(fx().call(member, "POST", movePath, Map.of("chapter", 2, "step", "TRY_DELIVERY", "reason", "권한")).status()).isEqualTo(403);

        Res inspect = api().send("GET", inspectPath, null, admin.cookie());
        assertThat(inspect.status()).isEqualTo(200);
        assertThat(inspect.body()).containsEntry("act", "ACT1").containsEntry("chapter", 2).containsEntry("step", "TRY_FISHING");
        assertThat((String) inspect.body().get("nextAction")).contains("TRY_FISHING");
        Map<String, Object> evidence = (Map<String, Object>) inspect.body().get("evidence");
        assertThat((List<Object>) evidence.get("stepCompletions")).hasSize(3);
        assertThat((Map<String, Object>) inspect.body().get("flags")).containsEntry("ACT4", true).containsEntry("FINALE_COMPLETION", true);
        assertThat(api().send("GET", "/api/v1/admin/main-story/flags", null, admin.cookie()).body()).containsEntry("PROLOGUE", true);

        long coins = jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, id);
        int claims = jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=?", Integer.class, id);

        // 특정 단계 재시작: 그 단계와 뒤 단계 완료 기록만 지운다
        Res restart = fx().call(admin, "POST", movePath, Map.of("chapter", 2, "step", "MEET_YUNA", "reason", "유나 단계 QA"));
        assertThat(restart.status()).isEqualTo(200);
        assertThat(restart.body()).containsEntry("changed", true).containsEntry("step", "MEET_YUNA");
        assertThat(jdbc.queryForList("SELECT step_code FROM main_story_step_completions WHERE player_id=?", String.class, id))
                .containsExactly("TRY_DELIVERY");
        // 같은 자리로 다시 = 아무것도 바꾸지 않고 감사 로그도 하나
        assertThat(fx().call(admin, "POST", movePath, Map.of("chapter", 2, "step", "MEET_YUNA", "reason", "다시")).body())
                .containsEntry("changed", false);
        // 앞 단계로 건너뛰기: 보상 없음
        Res jump = fx().call(admin, "POST", movePath, Map.of("chapter", 4, "step", "SETTLE_UPKEEP", "reason", "유지비 QA"));
        assertThat(jump.body()).containsEntry("chapter", 4).containsEntry("step", "SETTLE_UPKEEP");
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, id)).isEqualTo(coins);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=?", Integer.class, id)).isEqualTo(claims);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE admin_player_id=? AND action='MAIN_STORY_MOVE'",
                Integer.class, admin.playerId())).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT payload::text FROM admin_actions WHERE admin_player_id=? AND action='MAIN_STORY_MOVE' ORDER BY created_at DESC LIMIT 1",
                String.class, admin.playerId())).contains("\"rewardsGranted\": 0", "previous");

        // 잘못된 요청 · 6장 전 막 이동 · 본편 완료 계정
        assertThat(fx().call(admin, "POST", movePath, Map.of("chapter", 2, "step", "SETTLE_UPKEEP", "reason", "이동 QA")).code()).isEqualTo("INVALID_STORY_STEP");
        assertThat(fx().call(admin, "POST", movePath, Map.of("chapter", 2, "step", "TRY_DELIVERY")).code()).isEqualTo("INVALID_REQUEST");
        assertThat(fx().call(admin, "POST", movePath, Map.of("act", "ACT4", "reason", "이동 QA")).code()).isEqualTo("MAIN_STORY_NOT_CLEARED");
        jdbc.update("UPDATE main_story_progress SET status='COMPLETED',current_chapter=6,current_step='COMPLETED',completed_at=now() WHERE player_id=?", id);
        Res toAct = fx().call(admin, "POST", movePath, Map.of("act", "ACT4", "reason", "사업 QA"));
        assertThat(toAct.body()).containsEntry("campaignAct", "ACT4").containsEntry("changed", true);
        assertThat(api().send("GET", inspectPath, null, admin.cookie()).body()).containsEntry("act", "ACT4");
        UUID op = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,'MAIN_STORY_FINALE',?,?,'COMMITTED')",
                op, id, op.toString(), "0".repeat(64));
        jdbc.update("INSERT INTO main_story_finale(player_id,reward_coins,snapshot,business_operation_id) VALUES (?,0,'{}'::jsonb,?)", id, op);
        assertThat(fx().call(admin, "POST", movePath, Map.of("act", "ACT3", "reason", "이동 QA")).code()).isEqualTo("MAIN_STORY_FINALE_DONE");
    }

    private void prepareAtChapterSix(UUID playerId) {
        jdbc.update("""
                UPDATE main_story_progress SET status='PAUSED',current_chapter=6,max_reached_chapter=6,
                       current_step='COMBINE_CLUES',consecutive_failures=4,assist_level=2,
                       started_at=now()-interval '1 day',completed_at=NULL WHERE player_id=?
                """, playerId);
        for (int chapter : List.of(2, 3, 4, 6)) {
            jdbc.update("INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code) VALUES (?,1,?,?) ON CONFLICT DO NOTHING",
                    playerId, chapter, "QA_STEP_" + chapter);
            jdbc.update("INSERT INTO main_story_completion_acknowledgements(player_id,story_version,chapter) VALUES (?,1,?) ON CONFLICT DO NOTHING",
                    playerId, chapter);
        }
    }

    private UUID insertAsset(UUID playerId, String type) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,?,?,'ACTIVE')",
                id, type, playerId);
        return id;
    }
}
