package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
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

/** 스토리 검토 모드: 관리자 켜기 · 끄기, 내 계정 이전 · 다음 (보상 0 · 감사 로그). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class StoryReviewApiTest {
    private static final String STEP = "/api/v1/me/main-story/review-step";
    private static final String MINE = "/api/v1/me/main-story/review-mode";

    @Test
    void legacyBusinessActUsesTheFinalQualificationCursor() {
        var p = new AdminStoryOpsService.Progress("COMPLETED", 6, "COMPLETED");
        var cursor = StoryReviewService.cursor(p, "ACT4");
        assertThat(cursor.key()).isEqualTo("ACT5");
        assertThat(cursor.exact()).isTrue();
    }

    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;

    private ApiClient api() { return new ApiClient(port); }
    private AdminFixtures fx() { return new AdminFixtures(api(), jdbc); }
    private static String modePath(UUID id) { return "/api/v1/admin/players/" + id + "/main-story/review-mode"; }

    // Value: protects=only admins toggle review mode and on any active account (suspended blocked), with reason and audit; fails_when=guard, eligibility or audit is dropped; why_new=review mode is new; seam=none; no_claim=GitLab admin allow-list
    @Test
    void togglingRequiresAdminReasonAndActiveTarget() {
        Who admin = fx().admin();
        Who member = fx().member();
        Who target = fx().member();
        String path = modePath(target.playerId());

        assertThat(fx().call(member, "PUT", path, Map.of("enabled", true, "reason", "권한")).status()).isEqualTo(403);
        assertThat(api().send("GET", path, null, member.cookie()).status()).isEqualTo(403);
        assertThat(fx().call(admin, "PUT", path, Map.of("enabled", true)).code()).isEqualTo("INVALID_REQUEST");
        assertThat(fx().call(admin, "PUT", path, Map.of("enabled", true, "reason", "x".repeat(501))).code()).isEqualTo("INVALID_REQUEST");
        assertThat(api().send("GET", path, null, admin.cookie()).body()).containsEntry("enabled", false).containsEntry("allowed", true);

        // 일반 계정에도 켤 수 있다 (QA 를 일반 계정으로). 정지된 계정만 막는다
        Who banned = fx().member();
        jdbc.update("UPDATE accounts SET status='SUSPENDED' WHERE id=(SELECT account_id FROM players WHERE id=?)", banned.playerId());
        assertThat(fx().call(admin, "PUT", modePath(banned.playerId()), Map.of("enabled", true, "reason", "정지 계정")).code()).isEqualTo("REVIEW_MODE_NOT_ALLOWED");

        Res on = fx().call(admin, "PUT", path, Map.of("enabled", true, "reason", "2장 대사 검토"));
        assertThat(on.status()).isEqualTo(200);
        assertThat(on.body()).containsEntry("enabled", true).containsEntry("changed", true)
                .containsEntry("enabledBy", admin.playerId().toString()).containsEntry("reason", "2장 대사 검토");
        assertThat(on.body().get("enabledAt")).isNotNull();
        assertThat(fx().call(admin, "PUT", path, Map.of("enabled", true, "reason", "다시")).body()).containsEntry("changed", false);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action='MAIN_STORY_REVIEW_MODE' AND target_id=?",
                Integer.class, target.playerId().toString())).isOne();

        assertThat(fx().call(admin, "PUT", path, Map.of("enabled", false, "reason", "검토 끝")).body()).containsEntry("enabled", false);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action='MAIN_STORY_REVIEW_MODE' AND target_id=?",
                Integer.class, target.playerId().toString())).isEqualTo(2);
        assertThat(fx().call(target, "POST", STEP, Map.of("direction", "next")).status()).isEqualTo(403);
    }

    // Value: protects=review steps walk chapter 1 to finale and back one cell at a time with zero rewards; fails_when=boundaries, markers, 403 gate or ledger isolation break; why_new=review-step API is new; seam=none; no_claim=client rendering
    @Test
    @SuppressWarnings("unchecked")
    void walksWholeStoryBothWaysWithoutRewards() {
        Who admin = fx().admin();
        Who reviewer = fx().admin();
        UUID id = reviewer.playerId();
        jdbc.update("""
                UPDATE main_story_progress SET status='ACTIVE',current_chapter=1,max_reached_chapter=1,
                       current_step='ARRIVE_GWANGHWAMUN',completed_at=NULL WHERE player_id=?
                """, id);
        jdbc.update("DELETE FROM main_story_step_completions WHERE player_id=?", id);

        // 꺼진 계정: 403 · 상태는 꺼짐
        assertThat(fx().call(reviewer, "POST", STEP, Map.of("direction", "next")).status()).isEqualTo(403);
        assertThat(api().send("GET", MINE, null, reviewer.cookie()).body()).containsEntry("enabled", false);
        assertThat(fx().call(admin, "PUT", modePath(id), Map.of("enabled", true, "reason", "전체 흐름 검토")).status()).isEqualTo(200);

        // 검토 단계 이동이 보상을 주지 않는지만 보려고, 첫 조회에서 생길 수 있는 기록은 기준을 잡기 전에 만들어 둔다.
        api().send("GET", "/api/v1/me/main-story", null, reviewer.cookie());
        Map<String, Object> ledger = ledger(id);
        Res mine = api().send("GET", MINE, null, reviewer.cookie());
        assertThat(mine.body()).containsEntry("enabled", true).containsEntry("position", "1:ARRIVE_GWANGHWAMUN")
                .containsEntry("canPrev", false).containsEntry("canNext", true);
        assertThat(fx().call(reviewer, "POST", STEP, Map.of("direction", "prev")).code()).isEqualTo("REVIEW_STEP_EDGE");
        assertThat(fx().call(reviewer, "POST", STEP, Map.of("direction", "up")).code()).isEqualTo("INVALID_DIRECTION");

        int total = ((Number) mine.body().get("total")).intValue();
        int moves = 0;
        Map<String, Object> at = mine.body();
        while (Boolean.TRUE.equals(at.get("canNext"))) {
            Res r = fx().call(reviewer, "POST", STEP, Map.of("direction", "next", "from", at.get("position")));
            assertThat(r.status()).isEqualTo(200);
            at = r.body();
            moves++;
            if (moves == 6) {  // 1장 마지막 → 2장 첫 단계 (1장 6단계: 1102 첫 장소 발견 · 1104 홍대 둘러보기 단계 없앰)
                assertThat(at).containsEntry("chapter", 2).containsEntry("step", "GET_DRIVING_LICENSE");
                assertThat(jdbc.queryForObject("""
                        SELECT evidence_json->>'reviewSkip' FROM main_story_step_completions WHERE player_id=? AND step_code='TALK_TO_LOCAL'
                        """, String.class, id)).isEqualTo("true");
            }
            if ("ACT3".equals(at.get("position"))) {  // 6장 마지막 → 3막
                assertThat(jdbc.queryForMap("SELECT status,current_step FROM main_story_progress WHERE player_id=?", id))
                        .containsEntry("status", "COMPLETED").containsEntry("current_step", "COMPLETED");
            }
        }
        assertThat(moves).isEqualTo(total - 1);
        assertThat(at).containsEntry("position", "FINALE").containsEntry("act", "FINALE").containsEntry("canNext", false);
        assertThat(jdbc.queryForObject("SELECT act FROM main_story_campaign WHERE player_id=?", String.class, id)).isEqualTo("FINALE");
        assertThat(fx().call(reviewer, "POST", STEP, Map.of("direction", "next")).code()).isEqualTo("REVIEW_STEP_EDGE");
        assertThat(ledger(id)).as("건너뛰기로 보상 · 코인이 나가지 않음").isEqualTo(ledger);

        // 같은 화면에서 두 번 눌러도 한 칸만 (from 이 지금 자리와 다르면 그대로)
        Res stale = fx().call(reviewer, "POST", STEP, Map.of("direction", "prev", "from", "ACT5"));
        assertThat(stale.body()).containsEntry("changed", false).containsEntry("position", "FINALE");

        // 막 경계 → 6장으로 되돌리기
        for (String expected : List.of("ACT5", "ACT3", "6:RETURN_HOME", "6:PLAY_HOMERUN_DERBY", "6:CLUE_JAMSIL", "5:FULFILL_NPC_COMMISSION")) {
            Res r = fx().call(reviewer, "POST", STEP, Map.of("direction", "prev"));
            assertThat(r.body()).containsEntry("position", expected);
            moves++;
        }
        assertThat(jdbc.queryForMap("SELECT status,current_chapter,current_step,completed_at FROM main_story_progress WHERE player_id=?", id))
                .containsEntry("status", "ACTIVE").containsEntry("current_chapter", 5)
                .containsEntry("current_step", "FULFILL_NPC_COMMISSION").containsEntry("completed_at", null);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_campaign WHERE player_id=?", Integer.class, id)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_step_completions WHERE player_id=? AND chapter>=5",
                Integer.class, id)).isZero();
        assertThat(ledger(id)).isEqualTo(ledger);

        // 내 메인 스토리 화면도 새 단계 (조회 정리가 건너뛴 단계를 보상으로 바꾸지 않음)
        Res story = api().send("GET", "/api/v1/me/main-story", null, reviewer.cookie());
        assertThat(story.body()).containsEntry("currentChapter", 5).containsEntry("currentStep", "FULFILL_NPC_COMMISSION");
        assertThat(ledger(id)).isEqualTo(ledger);

        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action='MAIN_STORY_REVIEW_STEP' AND admin_player_id=?",
                Integer.class, id)).isEqualTo(moves);
        assertThat(jdbc.queryForObject("""
                SELECT payload::text FROM admin_actions WHERE action='MAIN_STORY_REVIEW_STEP' AND admin_player_id=?
                 ORDER BY created_at DESC LIMIT 1
                """, String.class, id)).contains("\"rewardsGranted\": 0", "\"before\": \"6:CLUE_JAMSIL\"",
                "\"after\": \"5:FULFILL_NPC_COMMISSION\"");

        // 본편을 끝낸 계정은 409
        UUID op = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,'MAIN_STORY_FINALE',?,?,'COMMITTED')",
                op, id, op.toString(), "0".repeat(64));
        jdbc.update("INSERT INTO main_story_finale(player_id,reward_coins,snapshot,business_operation_id) VALUES (?,0,'{}'::jsonb,?)", id, op);
        assertThat(fx().call(reviewer, "POST", STEP, Map.of("direction", "next")).code()).isEqualTo("MAIN_STORY_FINALE_DONE");
        assertThat(api().send("GET", MINE, null, reviewer.cookie()).body()).containsEntry("canNext", false).containsEntry("canPrev", false);
    }

    // Value: protects=a legacy step outside the move table steps to its chapter's first step or the previous chapter's last; fails_when=cursor falls back to index 0 or throws; seam=none; no_claim=other legacy codes
    @Test
    void legacyStepMovesToChapterEdges() {
        Who admin = fx().admin();
        Who reviewer = fx().admin();
        UUID id = reviewer.playerId();
        jdbc.update("UPDATE main_story_progress SET status='ACTIVE',current_chapter=3,max_reached_chapter=3,current_step='RECEIVE_FIRST_VEHICLE',completed_at=NULL WHERE player_id=?", id);
        assertThat(fx().call(admin, "PUT", modePath(id), Map.of("enabled", true, "reason", "옛 단계")).status()).isEqualTo(200);
        assertThat(fx().call(reviewer, "POST", STEP, Map.of("direction", "next")).body()).containsEntry("position", "3:RIDE_TO_BORI");
        jdbc.update("UPDATE main_story_progress SET current_step='RECEIVE_FIRST_VEHICLE' WHERE player_id=?", id);
        assertThat(fx().call(reviewer, "POST", STEP, Map.of("direction", "prev")).body()).containsEntry("position", "2:COMPLETE_FIRST_RACE");
    }

    private Map<String, Object> ledger(UUID id) {
        return jdbc.queryForMap("""
                SELECT (SELECT coin_balance FROM players WHERE id=:id) coins,
                       (SELECT count(*) FROM coin_transactions WHERE player_id=:id) coin_rows,
                       (SELECT count(*) FROM main_story_reward_claims WHERE player_id=:id) claims,
                       (SELECT count(*) FROM player_treasures WHERE player_id=:id) treasures,
                       (SELECT count(*) FROM player_passport_entries WHERE player_id=:id) passport,
                       (SELECT count(*) FROM owned_assets WHERE owner_player_id=:id) assets
                """.replace(":id", "'" + id + "'"));
    }
}
