package com.ssafy.seoulisland.generation.admin;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/** 8번 3단계 — 관리자: 모든 프로필의 생성 작업 검색 · 실패 이유 · 재시도 · 취소 · 자산 끄기 (AdminGuard · 감사). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminGenerationApiTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    com.ssafy.seoulisland.storage.ObjectStorage storage;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    @Test
    @DisplayName("관리자가 아니면 작업을 볼 수도 바꿀 수도 없다")
    void 관리자만() {
        Who member = fx().member();
        assertThat(fx().call(member, "GET", "/api/v1/admin/generation/jobs", null).status()).isEqualTo(403);
        assertThat(fx().call(member, "POST", "/api/v1/admin/generation/jobs/" + UUID.randomUUID() + "/retry",
                Map.of("reason", "x")).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("사용자 · 프로필 · 상태 · 기간으로 찾고 실패 이유가 보인다")
    @SuppressWarnings("unchecked")
    void 검색() {
        Who admin = fx().admin();
        Who owner = fx().member();
        UUID failed = insertJob(owner, "FAILED", "GLB_VALIDATION_FAILED", "바닥이 y=0 에 닿지 않습니다");
        UUID done = insertJob(owner, "SUCCEEDED", null, null);

        Res byPlayer = fx().call(admin, "GET", "/api/v1/admin/generation/jobs?player=" + owner.playerId(), null);
        assertThat(byPlayer.status()).isEqualTo(200);
        List<Map<String, Object>> rows = (List<Map<String, Object>>) (List<?>) byPlayer.list("jobs");
        assertThat(rows).extracting(r -> r.get("jobId")).containsExactlyInAnyOrder(failed.toString(), done.toString());

        Res onlyFailed = fx().call(admin, "GET", "/api/v1/admin/generation/jobs?player=" + owner.playerId()
                + "&profile=vehicle&status=FAILED", null);
        List<Map<String, Object>> failedRows = (List<Map<String, Object>>) (List<?>) onlyFailed.list("jobs");
        assertThat(failedRows).hasSize(1);
        assertThat(failedRows.get(0).get("errorCode")).isEqualTo("GLB_VALIDATION_FAILED");
        assertThat((String) failedRows.get(0).get("errorMessage")).contains("바닥");
        assertThat(failedRows.get(0).get("profile")).isEqualTo("VEHICLE");

        String nickname = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, owner.playerId());
        Res byNick = fx().call(admin, "GET", "/api/v1/admin/generation/jobs?player=" + nickname, null);
        assertThat(byNick.list("jobs")).hasSize(2);

        Res future = fx().call(admin, "GET", "/api/v1/admin/generation/jobs?player=" + owner.playerId()
                + "&from=2099-01-01T00:00:00Z", null);
        assertThat(future.list("jobs")).isEmpty();
        assertThat(fx().call(admin, "GET", "/api/v1/admin/generation/jobs?status=NOPE", null).status()).isEqualTo(400);

        Res detail = fx().call(admin, "GET", "/api/v1/admin/generation/jobs/" + failed, null);
        assertThat(detail.status()).isEqualTo(200);
        assertThat(detail.body().get("errorCode")).isEqualTo("GLB_VALIDATION_FAILED");
    }

    @Test
    @DisplayName("실패한 작업을 다시 돌리면 대기열로 가고 감사가 남는다. 진행 중이면 다시 돌릴 수 없다")
    void 재시도() {
        Who admin = fx().admin();
        Who owner = fx().member();
        UUID failed = insertJob(owner, "FAILED", "PROVIDER_CRASH", "모델이 죽음");

        assertThat(fx().call(admin, "POST", "/api/v1/admin/generation/jobs/" + failed + "/retry", Map.of()).status())
                .as("사유 필수").isEqualTo(400);
        Res retried = fx().call(admin, "POST", "/api/v1/admin/generation/jobs/" + failed + "/retry",
                Map.of("reason", "GPU 재시작 뒤 다시"));
        assertThat(retried.status()).isEqualTo(200);
        assertThat(retried.body().get("status")).isEqualTo("QUEUED");
        Map<String, Object> row = jdbc.queryForMap(
                "SELECT status, error_code, attempt_count, user_retry_count FROM generation_jobs WHERE id = ?", failed);
        assertThat(row.get("status")).isEqualTo("QUEUED");
        assertThat(row.get("error_code")).isNull();
        assertThat(row.get("user_retry_count")).as("사용자 재생성 횟수를 쓰지 않음").isEqualTo(0);
        assertThat(auditCount("GENERATION_JOB_RETRY", failed.toString())).isEqualTo(1L);

        assertThat(fx().call(admin, "POST", "/api/v1/admin/generation/jobs/" + failed + "/retry",
                Map.of("reason", "또 시도")).status()).isEqualTo(422);

        // 같은 사람의 다른 작업이 진행 중이면 (1인 1건) 막는다
        UUID other = insertJob(owner, "FAILED", "X", "y");
        Res blocked = fx().call(admin, "POST", "/api/v1/admin/generation/jobs/" + other + "/retry",
                Map.of("reason", "같이"));
        assertThat(blocked.status()).isEqualTo(429);
        jdbc.update("UPDATE generation_jobs SET status = 'CANCELLED', finished_at = now() WHERE id = ?", failed);
    }

    @Test
    @DisplayName("대기 중 작업은 바로 취소, 실행 중 작업은 취소 요청만 적는다")
    void 취소() {
        Who admin = fx().admin();
        UUID queued = insertJob(fx().member(), "QUEUED", null, null);
        UUID running = insertJob(fx().member(), "GENERATING", null, null);

        Res cancelQueued = fx().call(admin, "POST", "/api/v1/admin/generation/jobs/" + queued + "/cancel",
                Map.of("reason", "부적절한 사진"));
        assertThat(cancelQueued.status()).isEqualTo(200);
        assertThat(cancelQueued.body().get("status")).isEqualTo("CANCELLED");

        Res cancelRunning = fx().call(admin, "POST", "/api/v1/admin/generation/jobs/" + running + "/cancel",
                Map.of("reason", "부적절한 사진"));
        assertThat(cancelRunning.body().get("status")).isEqualTo("GENERATING");
        assertThat(cancelRunning.body().get("cancelRequested")).isEqualTo(true);
        assertThat(jdbc.queryForObject("SELECT cancel_requested_at IS NOT NULL FROM generation_jobs WHERE id = ?",
                Boolean.class, running)).isTrue();
        assertThat(fx().call(admin, "POST", "/api/v1/admin/generation/jobs/" + queued + "/cancel",
                Map.of("reason", "또 시도")).status()).isEqualTo(422);
        assertThat(auditCount("GENERATION_JOB_CANCEL", queued.toString())).isEqualTo(1L);
        jdbc.update("UPDATE generation_jobs SET status = 'CANCELLED', finished_at = now() WHERE id = ?", running);
    }

    @Test
    @DisplayName("생성 자산을 끄면 내 자산 목록에서 GLB 가 빠져 기본 모양이 되고, 켜면 돌아온다")
    @SuppressWarnings("unchecked")
    void 자산_끄기() {
        Who admin = fx().admin();
        Who owner = fx().member();
        UUID assetId = savedGeneratedVehicle(owner);
        assertThat(glbUrlOf(owner, assetId)).isNotNull();

        assertThat(fx().call(admin, "POST", "/api/v1/admin/generation/assets/" + assetId + "/disable", Map.of())
                .status()).as("사유 필수").isEqualTo(400);
        Res disabled = fx().call(admin, "POST", "/api/v1/admin/generation/assets/" + assetId + "/disable",
                Map.of("reason", "저작권 신고"));
        assertThat(disabled.status()).isEqualTo(200);
        assertThat(disabled.body().get("changed")).isEqualTo(true);
        assertThat(glbUrlOf(owner, assetId)).as("게임은 기본 모양").isNull();
        Res search = fx().call(admin, "GET", "/api/v1/admin/generation/jobs?player=" + owner.playerId(), null);
        assertThat(((List<Map<String, Object>>) (List<?>) search.list("jobs")).get(0).get("assetDisabled")).isEqualTo(true);

        Res enabled = fx().call(admin, "POST", "/api/v1/admin/generation/assets/" + assetId + "/enable",
                Map.of("reason", "신고 철회"));
        assertThat(enabled.body().get("changed")).isEqualTo(true);
        assertThat(glbUrlOf(owner, assetId)).isNotNull();
        assertThat(auditCount("GENERATED_ASSET_DISABLE", assetId.toString())).isEqualTo(1L);
        assertThat(auditCount("GENERATED_ASSET_ENABLE", assetId.toString())).isEqualTo(1L);
    }

    // --- 도우미 -------------------------------------------------------------

    private long auditCount(String action, String target) {
        return jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = ? AND target_id = ?",
                Long.class, action, target);
    }

    private UUID insertJob(Who who, String status, String errorCode, String errorMessage) {
        UUID templateId = jdbc.queryForObject(
                "SELECT id FROM vehicle_templates WHERE code = 'seoul-car' AND version = 1", UUID.class);
        UUID styleId = jdbc.queryForObject(
                "SELECT id FROM asset_style_profiles WHERE code = 'seoul-island' AND version = 1", UUID.class);
        UUID jobId = UUID.randomUUID();
        boolean terminal = List.of("SUCCEEDED", "FAILED", "TIMEOUT", "CANCELLED").contains(status);
        jdbc.update("""
                INSERT INTO generation_jobs
                       (id, requester_player_id, job_type, profile_code, vehicle_template_id, style_profile_id,
                        model_name, model_version, status, error_code, error_message, finished_at)
                VALUES (?, ?, 'IMAGE_TO_VEHICLE', 'VEHICLE', ?, ?, 'Hunyuan3D-2mv', 'turbo', ?, ?, ?, %s)
                """.formatted(terminal ? "now()" : "NULL"),
                jobId, who.playerId(), templateId, styleId, status, errorCode, errorMessage);
        return jobId;
    }

    /** 저장까지 끝난 AI 차 한 대 (파일 · 검사 통과 artifact · 자산 · GLB 연결). */
    private UUID savedGeneratedVehicle(Who owner) {
        UUID jobId = insertJob(owner, "SUCCEEDED", null, null);
        UUID fileId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO uploaded_files (id, uploader_player_id, purpose, storage_key, mime_type, size_bytes,
                                            checksum, scan_status, finalized_at)
                VALUES (?, ?, 'GENERATION_RESULT', ?, 'model/gltf-binary', 100, ?, 'CLEAN', now())
                """, fileId, owner.playerId(), storage.resultKey(jobId, fileId, "glb"), "a".repeat(64));
        UUID artifactId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO generation_artifacts (id, generation_job_id, model_file_id, validation_status,
                                                  polygon_count, file_size_bytes, width_m, height_m, length_m)
                VALUES (?, ?, ?, 'PASSED', 100, 100, 1.8, 1.4, 4.3)
                """, artifactId, jobId, fileId);
        UUID assetId = UUID.randomUUID();
        jdbc.update("INSERT INTO owned_assets (id, asset_type, owner_player_id, creator_player_id, lifecycle_status)"
                + " VALUES (?, 'VEHICLE', ?, ?, 'ACTIVE')", assetId, owner.playerId(), owner.playerId());
        jdbc.update("INSERT INTO generated_assets (owned_asset_id, generation_job_id, generation_artifact_id)"
                + " VALUES (?, ?, ?)", assetId, jobId, artifactId);
        jdbc.update("INSERT INTO asset_files (asset_id, uploaded_file_id, file_role) VALUES (?, ?, 'GLB')",
                assetId, fileId);
        return assetId;
    }

    @SuppressWarnings("unchecked")
    private String glbUrlOf(Who owner, UUID assetId) {
        Res assets = new ApiClient(port).send("GET", "/api/v1/me/assets?type=VEHICLE&size=50", null, owner.cookie());
        assertThat(assets.status()).as(String.valueOf(assets.body())).isEqualTo(200);
        return assets.list("items").stream().map(item -> (Map<String, Object>) item)
                .filter(item -> assetId.toString().equals(item.get("assetId")))
                .findFirst()
                .orElseThrow(() -> new AssertionError("자산이 목록에 없음: " + assets.body()))
                .get("glbUrl") instanceof String url ? url : null;
    }
}
