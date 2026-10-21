package com.ssafy.seoulisland.customization;

import static com.ssafy.seoulisland.support.CustomizationFixtures.data;
import static com.ssafy.seoulisland.support.CustomizationFixtures.key;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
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

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.CustomizationFixtures;
import com.ssafy.seoulisland.support.CustomizationFixtures.Player;
import com.ssafy.seoulisland.support.GenerationFixtures;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 실차 사진 분석 작업 (docs/api/vehicle-customization-api.md §6·§7).
 *
 * <p>사용자 API 와 worker 내부 API 를 진짜 서버로 오간다. 지켜야 할 것: 상태는 전이표대로만 움직인다,
 * 재시도·재claim 뒤 옛 worker 의 늦은 보고는 fencing 으로 막힌다, 결과 저장과 COMPLETED 는 함께 일어난다,
 * 실패·취소·timeout 은 preset·장착을 바꾸지 않는다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class VehicleImageJobApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private VehicleImageJobRecovery recovery;

    private CustomizationFixtures fx;
    private ApiClient api;

    private CustomizationFixtures fx() {
        if (fx == null) {
            api = new ApiClient(port);
            fx = new CustomizationFixtures(api, jdbc);
        }
        return fx;
    }

    private record Setup(Player player, String vehicle, String photo) {
    }

    private Setup setup() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        String photo = fx().upload(me, CustomizationFixtures.shared("fixtures/photos/red-car.jpg"), "image/jpeg");
        return new Setup(me, vehicle, photo);
    }

    // --- 접수 -----------------------------------------------------------------

    @Test
    @DisplayName("접수는 202 QUEUED + outbox 이벤트. 같은 키는 같은 작업, 다른 본문은 키 재사용, 진행 중이면 ANALYSIS_IN_PROGRESS")
    void 접수와_멱등성() {
        Setup s = setup();
        String k = key();
        Res accepted = analyze(s.player(), s.photo(), s.vehicle(), "seoul-car", 1, k);
        assertThat(accepted.status()).as(accepted.body().toString()).isEqualTo(202);
        assertThat(accepted.body()).containsEntry("status", "QUEUED").containsEntry("attempt", 1);
        String jobId = (String) accepted.body().get("jobId");
        assertThat(count("SELECT count(*) FROM outbox_events WHERE event_type = 'VEHICLE_IMAGE_JOB_QUEUED'"
                + " AND aggregate_id = ?::uuid", jobId)).isEqualTo(1);

        Res replay = analyze(s.player(), s.photo(), s.vehicle(), "seoul-car", 1, k);
        assertThat(replay.status()).isEqualTo(202);
        assertThat(replay.body().get("jobId")).isEqualTo(jobId);
        assertThat(count("SELECT count(*) FROM vehicle_image_jobs WHERE requester_player_id = ?::uuid", s.player().id()))
                .isEqualTo(1);
        String otherPhoto = fx().upload(s.player(), CustomizationFixtures.shared("fixtures/photos/red-car.png"), "image/png");
        assertThat(analyze(s.player(), otherPhoto, s.vehicle(), "seoul-car", 1, k).code())
                .isEqualTo("IDEMPOTENCY_KEY_REUSED");
        Res busy = analyze(s.player(), otherPhoto, s.vehicle(), "seoul-car", 1, key());
        assertThat(busy.status()).isEqualTo(409);
        assertThat(busy.code()).isEqualTo("ANALYSIS_IN_PROGRESS");
        assertThat(analyze(s.player(), s.photo(), s.vehicle(), "seoul-car", 1, null).code()).isEqualTo("INVALID_REQUEST");

        Res job = fx().get(s.player(), "/api/v1/vehicle-images/jobs/" + jobId);
        assertThat(job.body()).containsEntry("status", "QUEUED").containsEntry("progressPercent", 0)
                .containsEntry("attempt", 1).containsEntry("retryable", false).containsEntry("error", null)
                .containsEntry("vehicleAssetId", s.vehicle());
        assertThat(job.list("candidates")).isEmpty();
    }

    @Test
    @DisplayName("접수 검사: finalize 전·남의 파일은 FILE_NOT_OWNED, 남의 차 404, GLB·템플릿 불일치 422, WebP 허용")
    void 접수_검사() {
        Setup s = setup();
        Player other = fx().newPlayer();
        String theirVehicle = fx().baseVehicle(other);
        String theirPhoto = fx().upload(other, CustomizationFixtures.shared("fixtures/photos/red-car.jpg"), "image/jpeg");

        assertThat(analyze(s.player(), theirPhoto, s.vehicle(), "seoul-car", 1, key()).code()).isEqualTo("FILE_NOT_OWNED");
        assertThat(analyze(s.player(), UUID.randomUUID().toString(), s.vehicle(), "seoul-car", 1, key()).status())
                .isEqualTo(404);
        assertThat(analyze(s.player(), pendingUpload(s.player()), s.vehicle(), "seoul-car", 1, key()).code())
                .isEqualTo("FILE_NOT_OWNED");
        assertThat(analyze(s.player(), s.photo(), theirVehicle, "seoul-car", 1, key()).code())
                .isEqualTo("RESOURCE_NOT_FOUND");
        assertThat(analyze(s.player(), s.photo(), s.vehicle(), "seoul-car", 2, key()).code())
                .isEqualTo("INCOMPATIBLE_TEMPLATE");
        assertThat(analyze(s.player(), s.photo(), s.vehicle(), "other-car", 1, key()).code())
                .isEqualTo("INCOMPATIBLE_TEMPLATE");
        String glb = savedGlbVehicle(s.player());
        assertThat(analyze(s.player(), s.photo(), glb, "seoul-car", 1, key()).code()).isEqualTo("INCOMPATIBLE_TEMPLATE");
        assertThat(count("SELECT count(*) FROM vehicle_image_jobs WHERE requester_player_id = ?::uuid", s.player().id()))
                .as("거부된 접수는 작업을 남기지 않는다").isZero();

        String webp = fx().upload(s.player(), CustomizationFixtures.shared("fixtures/photos/red-car.webp"), "image/webp");
        assertThat(analyze(s.player(), webp, s.vehicle(), "seoul-car", 1, key()).status()).isEqualTo(202);
    }

    // --- worker 흐름 ------------------------------------------------------------

    @Test
    @DisplayName("claim → 단계별 heartbeat → complete 가 전이표대로 움직이고, 결과와 COMPLETED 가 함께 저장된다")
    void 정상_흐름() {
        Setup s = setup();
        int presetsBefore = presets(s.vehicle());
        String jobId = queued(s);

        Res claim = fx().worker("/claim", Map.of(), null);
        assertThat(claim.status()).as(claim.body().toString()).isEqualTo(200);
        assertThat(claim.body()).containsEntry("jobId", jobId).containsEntry("attempt", 1)
                .containsEntry("vehicleAssetId", s.vehicle());
        assertThat(claim.child("template")).containsEntry("code", "seoul-car").containsEntry("version", 1);
        assertThat(claim.child("source")).containsEntry("mimeType", "image/jpeg").containsKeys("downloadUrl", "sizeBytes",
                "checksum");
        assertThat(claim.child("limits")).containsEntry("maxBytes", 10485760).containsEntry("minSidePx", 256);
        String token = (String) claim.body().get("leaseToken");
        assertThat(jdbc.queryForObject("SELECT lease_token_hash FROM vehicle_image_jobs WHERE id = ?::uuid", String.class,
                jobId)).as("DB 에는 해시만").isNotEqualTo(token).hasSize(64);
        assertThat(status(s, jobId)).isEqualTo("ANALYZING");
        assertThat(fx().worker("/claim", Map.of(), null).status()).as("다른 QUEUED 가 없으면 204").isEqualTo(204);

        assertThat(heartbeat(jobId, token, 1, "GENERATING", null).code()).as("단계를 건너뛸 수 없다")
                .isEqualTo("INVALID_STATE_TRANSITION");
        Res hb = heartbeat(jobId, token, 1, "REMOVING_BACKGROUND", null);
        assertThat(hb.status()).as(hb.body().toString()).isEqualTo(200);
        assertThat(hb.body()).containsEntry("status", "REMOVING_BACKGROUND").containsEntry("cancelRequested", false);
        assertThat(hb.body().get("leaseExpiresAt")).isNotNull();
        assertThat(heartbeat(jobId, token, 1, "ANALYZING", null).code()).as("뒤로 갈 수 없다")
                .isEqualTo("INVALID_STATE_TRANSITION");
        assertThat(heartbeat(jobId, token, 1, "REMOVING_BACKGROUND", 30).status()).as("같은 단계 유지").isEqualTo(200);
        assertThat(complete(jobId, token, 1, List.of(candidate("dominant", s.vehicle()))).code())
                .as("GENERATING 전에는 완료할 수 없다").isEqualTo("INVALID_STATE_TRANSITION");
        assertThat(heartbeat(jobId, token, 1, "EXTRACTING_STYLE", 60).status()).isEqualTo(200);
        assertThat(heartbeat(jobId, token, 1, "GENERATING", null).status()).isEqualTo(200);
        assertThat(fx().get(s.player(), "/api/v1/vehicle-images/jobs/" + jobId).body().get("progressPercent")).isEqualTo(85);

        // 잘못된 후보는 결과도 상태 변경도 남기지 않는다 (한 트랜잭션)
        Map<String, Object> manual = candidate("dominant", s.vehicle());
        customization(manual).put("source", "manual");
        Res rejected = complete(jobId, token, 1, List.of(manual));
        assertThat(rejected.code()).isEqualTo("INVALID_CUSTOMIZATION");
        assertThat(String.valueOf(rejected.details().get("path"))).startsWith("/candidates/0/customization/source");
        Map<String, Object> upload = candidate("dominant", s.vehicle());
        @SuppressWarnings("unchecked")
        List<Object> decals = (List<Object>) customization(upload).get("decals");
        decals.add(CustomizationFixtures.uploadDecal(UUID.randomUUID().toString()));
        assertThat(complete(jobId, token, 1, List.of(upload)).code()).isEqualTo("INVALID_CUSTOMIZATION");
        assertThat(complete(jobId, token, 1, List.of(candidate("dominant", UUID.randomUUID().toString()))).code())
                .isEqualTo("INVALID_CUSTOMIZATION");
        List<Object> six = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            six.add(candidate("c" + i, s.vehicle()));
        }
        assertThat(complete(jobId, token, 1, six).code()).isEqualTo("INVALID_REQUEST");
        assertThat(complete(jobId, token, 1, List.of()).code()).isEqualTo("INVALID_REQUEST");
        assertThat(status(s, jobId)).isEqualTo("GENERATING");
        assertThat(count("SELECT count(*) FROM vehicle_image_job_results WHERE job_id = ?::uuid", jobId)).isZero();

        Map<String, Object> rotated = candidate("dominant", s.vehicle());
        @SuppressWarnings("unchecked")
        Map<String, Object> decal0 = (Map<String, Object>) ((List<Object>) customization(rotated).get("decals")).get(0);
        decal0.put("rotation", 190);
        Res done = complete(jobId, token, 1, List.of(rotated, candidate("vivid", s.vehicle())));
        assertThat(done.status()).as(done.body().toString()).isEqualTo(200);
        assertThat(done.body()).containsEntry("jobId", jobId).containsEntry("status", "COMPLETED");

        Res job = fx().get(s.player(), "/api/v1/vehicle-images/jobs/" + jobId);
        assertThat(job.body()).containsEntry("status", "COMPLETED").containsEntry("progressPercent", 100)
                .containsEntry("retryable", false);
        assertThat(job.list("candidates")).hasSize(2);
        @SuppressWarnings("unchecked")
        Map<String, Object> first = (Map<String, Object>) job.list("candidates").get(0);
        assertThat(first).containsEntry("candidateId", "dominant").containsEntry("label", "대표색");
        @SuppressWarnings("unchecked")
        Map<String, Object> firstData = (Map<String, Object>) first.get("customization");
        assertThat(firstData).containsEntry("source", "image");
        @SuppressWarnings("unchecked")
        Map<String, Object> firstDecal = (Map<String, Object>) ((List<Object>) firstData.get("decals")).get(0);
        assertThat(((Number) firstDecal.get("rotation")).intValue()).isEqualTo(-170);

        // 끝난 작업에 대한 보고는 모두 lease 를 잃은 것이다
        assertThat(complete(jobId, token, 1, List.of(candidate("dominant", s.vehicle()))).code()).isEqualTo("JOB_LEASE_LOST");
        assertThat(heartbeat(jobId, token, 1, "GENERATING", null).code()).isEqualTo("JOB_LEASE_LOST");
        assertThat(presets(s.vehicle())).as("분석 결과는 저장할 때만 preset 이 된다").isEqualTo(presetsBefore);
        assertThat(retry(s.player(), jobId).code()).isEqualTo("JOB_NOT_RETRYABLE");
        assertThat(cancel(s.player(), jobId).code()).isEqualTo("INVALID_STATE_TRANSITION");
    }

    @Test
    @DisplayName("lease fencing: 다른 token·attempt·worker·만료 lease 는 JOB_LEASE_LOST, 재시도 뒤 옛 worker 의 보고도 막힌다")
    void lease_fencing() {
        Setup s = setup();
        String jobId = queued(s);
        String token = claimToken(jobId);

        assertThat(heartbeat(jobId, "not-the-token", 1, "ANALYZING", null).code()).isEqualTo("JOB_LEASE_LOST");
        assertThat(heartbeat(jobId, token, 2, "ANALYZING", null).code()).isEqualTo("JOB_LEASE_LOST");
        assertThat(heartbeat(jobId, null, 1, "ANALYZING", null).code()).isEqualTo("JOB_LEASE_LOST");
        assertThat(api.sendWithHeaders("POST", "/internal/v1/vehicle-image-jobs/" + jobId + "/heartbeat",
                Map.of("attempt", 1, "status", "ANALYZING"), Map.of("X-Worker-Id", "test-worker",
                        "X-Worker-Secret", "wrong", "X-Lease-Token", token)).status()).isEqualTo(401);

        // 인프라 실패 → retryable → 재시도 → 새 claim
        Res failed = fail(jobId, token, 1, "WORKER_INTERNAL", true, null);
        assertThat(failed.status()).as(failed.body().toString()).isEqualTo(200);
        assertThat(failed.body()).containsEntry("status", "FAILED").containsEntry("retryable", true);
        Res job = fx().get(s.player(), "/api/v1/vehicle-images/jobs/" + jobId);
        assertThat(job.child("error")).containsEntry("code", "WORKER_INTERNAL");

        Res retried = retry(s.player(), jobId);
        assertThat(retried.status()).isEqualTo(202);
        assertThat(retried.body()).containsEntry("status", "QUEUED").containsEntry("attempt", 2);
        assertThat(fx().get(s.player(), "/api/v1/vehicle-images/jobs/" + jobId).body().get("error")).isNull();
        assertThat(count("SELECT count(*) FROM outbox_events WHERE aggregate_id = ?::uuid", jobId)).isEqualTo(2);

        Res reclaim = fx().worker("/claim", Map.of(), null);
        assertThat(reclaim.body()).containsEntry("jobId", jobId).containsEntry("attempt", 2);
        String newToken = (String) reclaim.body().get("leaseToken");
        assertThat(newToken).isNotEqualTo(token);
        // 옛 worker(옛 token)의 늦은 보고는 attempt 가 맞든 틀리든 거절
        assertThat(heartbeat(jobId, token, 1, "ANALYZING", null).code()).isEqualTo("JOB_LEASE_LOST");
        assertThat(fail(jobId, token, 2, "WORKER_INTERNAL", true, null).code()).isEqualTo("JOB_LEASE_LOST");
        assertThat(heartbeat(jobId, newToken, 1, "ANALYZING", null).code()).isEqualTo("JOB_LEASE_LOST");

        // lease 만료 뒤에는 새 token 도 보고할 수 없다
        jdbc.update("UPDATE vehicle_image_jobs SET lease_expires_at = now() - interval '1 second' WHERE id = ?::uuid", jobId);
        assertThat(heartbeat(jobId, newToken, 2, "ANALYZING", null).code()).isEqualTo("JOB_LEASE_LOST");
    }

    @Test
    @DisplayName("사용자 원인 실패는 retryable=false 로 고정되고 재시도할 수 없다. 모르는 오류 코드는 400")
    void 사용자_원인_실패() {
        Setup s = setup();
        String jobId = queued(s);
        String token = claimToken(jobId);
        assertThat(fail(jobId, token, 1, "NOT_A_CODE", false, null).code()).isEqualTo("INVALID_REQUEST");

        Res failed = fail(jobId, token, 1, "IMAGE_QUALITY_TOO_LOW", true, "dark");
        assertThat(failed.body()).containsEntry("status", "FAILED").containsEntry("retryable", false);
        Res job = fx().get(s.player(), "/api/v1/vehicle-images/jobs/" + jobId);
        assertThat(job.child("error")).containsEntry("code", "IMAGE_QUALITY_TOO_LOW").containsEntry("reason", "dark")
                .containsEntry("message", "사진이 너무 어두워요");
        Res retry = retry(s.player(), jobId);
        assertThat(retry.status()).isEqualTo(409);
        assertThat(retry.code()).isEqualTo("JOB_NOT_RETRYABLE");

        // 끝났으니 새 분석을 받을 수 있다
        assertThat(analyze(s.player(), s.photo(), s.vehicle(), "seoul-car", 1, key()).status()).isEqualTo(202);
    }

    @Test
    @DisplayName("worker 가 자기 deadline 초과를 JOB_TIMEOUT 으로 알리면 FAILED 가 아니라 TIMEOUT 이고 다시 시도할 수 있다")
    void worker_deadline_timeout() {
        Setup s = setup();
        String jobId = queued(s);
        String token = claimToken(jobId);
        Res reported = fail(jobId, token, 1, "JOB_TIMEOUT", true, "deadline");
        assertThat(reported.body()).containsEntry("status", "TIMEOUT").containsEntry("retryable", true);
        Res job = fx().get(s.player(), "/api/v1/vehicle-images/jobs/" + jobId);
        assertThat(job.body()).containsEntry("status", "TIMEOUT");
        assertThat(job.child("error")).containsEntry("code", "JOB_TIMEOUT").containsEntry("reason", "deadline");
        assertThat(retry(s.player(), jobId).body()).containsEntry("status", "QUEUED").containsEntry("attempt", 2);
    }

    @Test
    @DisplayName("timeout: QUEUED 15분·진행 중 lease 만료 → TIMEOUT(JOB_TIMEOUT, retryable). 재시도는 attempt 3 까지")
    void timeout과_재시도_상한() {
        Setup s = setup();
        String jobId = queued(s);
        jdbc.update("UPDATE vehicle_image_jobs SET queued_at = now() - interval '16 minutes' WHERE id = ?::uuid", jobId);
        assertThat(recovery.reclaim(Instant.now())).isGreaterThanOrEqualTo(1);
        Res job = fx().get(s.player(), "/api/v1/vehicle-images/jobs/" + jobId);
        assertThat(job.body()).containsEntry("status", "TIMEOUT").containsEntry("retryable", true);
        assertThat(job.child("error")).containsEntry("code", "JOB_TIMEOUT");

        assertThat(retry(s.player(), jobId).body()).containsEntry("attempt", 2);
        String token = claimToken(jobId);
        jdbc.update("UPDATE vehicle_image_jobs SET lease_expires_at = now() - interval '1 second' WHERE id = ?::uuid", jobId);
        assertThat(recovery.reclaim(Instant.now())).isGreaterThanOrEqualTo(1);
        assertThat(status(s, jobId)).isEqualTo("TIMEOUT");
        assertThat(heartbeat(jobId, token, 2, "ANALYZING", null).code()).isEqualTo("JOB_LEASE_LOST");

        assertThat(retry(s.player(), jobId).body()).containsEntry("attempt", 3);
        jdbc.update("UPDATE vehicle_image_jobs SET queued_at = now() - interval '16 minutes' WHERE id = ?::uuid", jobId);
        recovery.reclaim(Instant.now());
        Res last = fx().get(s.player(), "/api/v1/vehicle-images/jobs/" + jobId);
        assertThat(last.body()).containsEntry("status", "TIMEOUT").containsEntry("attempt", 3)
                .containsEntry("retryable", false);
        assertThat(retry(s.player(), jobId).code()).isEqualTo("JOB_NOT_RETRYABLE");

        // 아직 기한이 남은 작업은 건드리지 않는다
        String fresh = (String) analyze(s.player(), s.photo(), s.vehicle(), "seoul-car", 1, key()).body().get("jobId");
        recovery.reclaim(Instant.now());
        assertThat(status(s, fresh)).isEqualTo("QUEUED");
    }

    @Test
    @DisplayName("취소: QUEUED 는 바로, 진행 중은 cancel_requested_at 을 남기고 lease 를 끊는다. 남의 작업은 404")
    void 취소() {
        Setup s = setup();
        String queuedJob = queued(s);
        Player other = fx().newPlayer();
        assertThat(fx().get(other, "/api/v1/vehicle-images/jobs/" + queuedJob).status()).isEqualTo(404);
        assertThat(cancel(other, queuedJob).status()).isEqualTo(404);
        assertThat(retry(other, queuedJob).status()).isEqualTo(404);

        Res cancelled = cancel(s.player(), queuedJob);
        assertThat(cancelled.status()).isEqualTo(200);
        assertThat(cancelled.body()).containsEntry("jobId", queuedJob).containsEntry("status", "CANCELLED");
        assertThat(cancel(s.player(), queuedJob).code()).isEqualTo("INVALID_STATE_TRANSITION");
        assertThat(retry(s.player(), queuedJob).code()).isEqualTo("JOB_NOT_RETRYABLE");

        String running = queued(s);
        String token = claimToken(running);
        assertThat(heartbeat(running, token, 1, "REMOVING_BACKGROUND", null).status()).isEqualTo(200);
        assertThat(cancel(s.player(), running).body()).containsEntry("status", "CANCELLED");
        assertThat(jdbc.queryForObject("SELECT cancel_requested_at IS NOT NULL AND lease_token_hash IS NULL"
                + " FROM vehicle_image_jobs WHERE id = ?::uuid", Boolean.class, running)).isTrue();
        assertThat(heartbeat(running, token, 1, "REMOVING_BACKGROUND", null).code()).isEqualTo("JOB_LEASE_LOST");
        assertThat(fail(running, token, 1, "WORKER_INTERNAL", true, null).code()).isEqualTo("JOB_LEASE_LOST");
    }

    // --- 도움 -----------------------------------------------------------------

    private String queued(Setup s) {
        fx().drainImageJobs();
        Res res = analyze(s.player(), s.photo(), s.vehicle(), "seoul-car", 1, key());
        assertThat(res.status()).as(res.body().toString()).isEqualTo(202);
        return (String) res.body().get("jobId");
    }

    private String claimToken(String expectedJob) {
        Res claim = fx().worker("/claim", Map.of(), null);
        assertThat(claim.body().get("jobId")).isEqualTo(expectedJob);
        return (String) claim.body().get("leaseToken");
    }

    private Res analyze(Player me, String file, String vehicle, String code, int version, String k) {
        return fx().call(me, "POST", "/api/v1/vehicle-images/analyze", Map.of("fileId", file, "vehicleAssetId", vehicle,
                "templateCode", code, "templateVersion", version), k);
    }

    private Res retry(Player me, String jobId) {
        return fx().call(me, "POST", "/api/v1/vehicle-images/jobs/" + jobId + "/retry", null, null);
    }

    private Res cancel(Player me, String jobId) {
        return fx().call(me, "POST", "/api/v1/vehicle-images/jobs/" + jobId + "/cancel", null, null);
    }

    private Res heartbeat(String jobId, String token, int attempt, String status, Integer progress) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("attempt", attempt);
        body.put("status", status);
        if (progress != null) {
            body.put("progressPercent", progress);
        }
        return fx().worker("/" + jobId + "/heartbeat", body, token);
    }

    private Res complete(String jobId, String token, int attempt, List<?> candidates) {
        return fx().worker("/" + jobId + "/complete", Map.of("attempt", attempt, "candidates", candidates,
                "analysis", Map.of("model", "test")), token);
    }

    private Res fail(String jobId, String token, int attempt, String code, boolean retryable, String reason) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("attempt", attempt);
        body.put("errorCode", code);
        body.put("errorMessage", "사진이 너무 어두워요");
        body.put("retryable", retryable);
        if (reason != null) {
            body.put("reason", reason);
        }
        return fx().worker("/" + jobId + "/fail", body, token);
    }

    private static Map<String, Object> candidate(String id, String vehicle) {
        Map<String, Object> customization = data(vehicle);
        customization.put("source", "image");
        Map<String, Object> candidate = new LinkedHashMap<>();
        candidate.put("candidateId", id);
        candidate.put("label", "대표색");
        candidate.put("customization", customization);
        candidate.put("metrics", Map.of("bodyLab", List.of(42.1, 61.3, 35.0), "coverage", 0.31, "confidence", 0.86));
        return candidate;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> customization(Map<String, Object> candidate) {
        return (Map<String, Object>) candidate.get("customization");
    }

    private String status(Setup s, String jobId) {
        return (String) fx().get(s.player(), "/api/v1/vehicle-images/jobs/" + jobId).body().get("status");
    }

    private int presets(String vehicle) {
        return count("SELECT count(*) FROM vehicle_customizations WHERE vehicle_asset_id = ?::uuid", vehicle);
    }

    private String savedGlbVehicle(Player owner) {
        // 생성 GLB 차 + 기준 차 = 차 두 대: 보유 한도(기본 1)를 넘으니 차고 슬롯을 준다
        com.ssafy.seoulisland.support.PropertyFixtures.garage(jdbc, owner.id());
        String jobId = new GenerationFixtures(api, jdbc).succeededJob(owner.session());
        Res saved = fx().call(owner, "POST", "/api/v1/generation-jobs/" + jobId + "/save", null, key());
        assertThat(saved.status()).as(saved.body().toString()).isEqualTo(201);
        return (String) saved.body().get("assetId");
    }

    @SuppressWarnings("unchecked")
    private String pendingUpload(Player me) {
        byte[] png = CustomizationFixtures.png(300, 300, false);
        Res presign = api.send("POST", "/api/v1/uploads/presign", Map.of("mimeType", "image/png",
                "sizeBytes", png.length, "checksum", ApiClient.sha256(png)), me.session());
        return (String) presign.body().get("fileId");
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }
}
