package com.ssafy.seoulisland.generation.worker;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.generation.validation.GlbFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * worker 내부 API 계약.
 *
 * <p>여기서 지키려는 불변 조건은 세 가지다.
 * <ol>
 *   <li>사용자 세션으로는 이 경로에 닿을 수 없고, 서비스 자격만 통과한다.</li>
 *   <li>같은 작업이 두 worker 에게 동시에 가지 않는다.</li>
 *   <li>worker 의 보고를 그대로 믿지 않는다 — 올라온 GLB 를 서버가 직접 검사한다.</li>
 * </ol>
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class WorkerApiTest {

    /** application-test.yml 의 app.worker.credentials 와 같아야 한다. */
    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private GenerationJobRecovery recovery;

    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean
    com.ssafy.seoulisland.vehicle.VehicleQualityWarnings quality;

    @Test void warningOnlyAndOptionalCheckFailureNeverFailValidGeneration() {
        for(boolean checkError:List.of(false,true)) {
            drainQueue(); String jobId=queueJob();
            java.util.UUID player=jdbc.queryForObject("SELECT requester_player_id FROM generation_jobs WHERE id=?::uuid",java.util.UUID.class,jobId);
            org.mockito.Mockito.doReturn(true).when(quality).allows(player);
            jdbc.update("UPDATE generation_jobs SET generation_mode='GAME_DESIGN' WHERE id=?::uuid",jobId);
            if(checkError) org.mockito.Mockito.doThrow(new IllegalStateException("fixture checker error")).when(quality).forJob(org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.any());
            Res claimed=claim(); byte[] glb=GlbFixtures.car(0,6.5,1.8,.6);
            uploadModel(claimed,glb); uploadTicket(ticket(claimed,"thumbnail"),pngBytes());
            Res done=complete(jobId,(String)claimed.body().get("leaseToken"),claimed,glb.length,1000,"1.80","0.60","6.50");
            assertThat(done.status()).as("%s",done.body()).isEqualTo(200);
            assertThat(done.body().get("status")).isEqualTo("SUCCEEDED"); assertThat(artifactStatusOf(jobId)).isEqualTo("PASSED");
            String status=jdbc.queryForObject("SELECT validation_report_json->'qualityWarnings'->>'status' FROM generation_artifacts WHERE generation_job_id=?::uuid",String.class,jobId);
            assertThat(status).isEqualTo(checkError?"UNAVAILABLE":"WARNING");
        }
        drainQueue(); String broken=queueJob();
        java.util.UUID owner=jdbc.queryForObject("SELECT requester_player_id FROM generation_jobs WHERE id=?::uuid",java.util.UUID.class,broken);
        org.mockito.Mockito.doReturn(true).when(quality).allows(owner);
        Res claimed=claim(); byte[] junk="broken glb fixture".getBytes(StandardCharsets.UTF_8);
        uploadModel(claimed,junk);uploadTicket(ticket(claimed,"thumbnail"),pngBytes());
        Res blocked=complete(broken,(String)claimed.body().get("leaseToken"),claimed,junk.length,1000,"1.80","1.45","4.30");
        assertThat(blocked.body().get("status")).isEqualTo("FAILED");assertThat(artifactStatusOf(broken)).isEqualTo("FAILED");
    }

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    // --- 인증 --------------------------------------------------------------

    @Test
    @DisplayName("worker 자격 없이는 내부 API 에 닿을 수 없다")
    void 자격_없으면_401() {
        Res noHeaders = api().send("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), null);

        assertThat(noHeaders.status()).isEqualTo(401);
        assertThat(noHeaders.code()).isEqualTo("AUTH_REQUIRED");
    }

    @Test
    @DisplayName("비밀값이 틀리면 거부한다")
    void 잘못된_비밀값은_401() {
        Res wrong = worker("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(),
                WORKER_ID, "wrong-secret", null);

        assertThat(wrong.status()).isEqualTo(401);
    }

    @Test
    @DisplayName("사용자 세션으로는 worker API 를 쓸 수 없다")
    void 사용자_세션은_401() {
        String session = api().newSession();

        Res asUser = api().send("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), session);

        assertThat(asUser.status()).isEqualTo(401);
    }

    // --- claim -------------------------------------------------------------

    @Test
    @DisplayName("대기열이 비면 204 로 답한다")
    void 큐가_비면_204() {
        drainQueue();

        Res claimed = claim();

        assertThat(claimed.status()).isEqualTo(204);
    }

    @Test
    @DisplayName("작업을 집으면 임대 토큰과 입력·업로드 티켓을 받는다")
    void claim_성공() {
        drainQueue();
        String jobId = queueJob();

        Res claimed = claim();

        assertThat(claimed.status()).isEqualTo(200);
        assertThat(claimed.body().get("jobId")).isEqualTo(jobId);
        assertThat((String) claimed.body().get("leaseToken")).isNotBlank();
        assertThat(claimed.body().get("modelName")).isEqualTo("Hunyuan3D-2mv");
        assertThat(claimed.child("vehicleTemplate").get("code")).isEqualTo("seoul-car");
        // 템플릿 상한이 JSON 으로 그대로 전달돼야 worker 가 그 기준에 맞춰 만든다
        assertThat(claimed.child("vehicleTemplate").get("limitConfig").toString()).contains("maxPolygonCount");
        assertThat(claimed.list("inputs")).hasSize(1);
        assertThat(claimed.child("upload")).containsKeys("model", "thumbnail");
        assertThat(statusOf(jobId)).isEqualTo("PREPROCESSING");
        // 8번 공통 프로필: 차량 작업은 VEHICLE 프로필이고 검사 기준은 템플릿 기준과 같다
        assertThat(claimed.child("profile").get("code")).isEqualTo("VEHICLE");
        assertThat(claimed.child("profile").get("outputKind")).isEqualTo("GLB");
        assertThat(claimed.child("profile").get("limitConfig").toString())
                .isEqualTo(claimed.child("vehicleTemplate").get("limitConfig").toString());
        assertThat(jdbc.queryForObject("SELECT profile_code FROM generation_jobs WHERE id = ?::uuid",
                String.class, jobId)).isEqualTo("VEHICLE");
    }

    @Test
    @DisplayName("임대 토큰 평문은 DB 에 남지 않는다")
    void 토큰_평문은_저장하지_않는다() {
        drainQueue();
        String jobId = queueJob();
        Res claimed = claim();
        String token = (String) claimed.body().get("leaseToken");

        String storedHash = jdbc.queryForObject(
                "SELECT lease_token_hash FROM generation_jobs WHERE id = ?::uuid", String.class, jobId);

        assertThat(storedHash).isNotNull().hasSize(64).matches("[0-9a-f]{64}");
        assertThat(storedHash).isNotEqualTo(token);
    }

    @Test
    @DisplayName("같은 작업이 두 worker 에게 동시에 가지 않는다")
    void 중복_claim_차단() throws Exception {
        drainQueue();
        queueJob();

        try (ExecutorService pool = Executors.newFixedThreadPool(4)) {
            List<Callable<Integer>> racers = List.of(
                    () -> claim().status(), () -> claim().status(),
                    () -> claim().status(), () -> claim().status());
            List<Future<Integer>> results = pool.invokeAll(racers);

            long wonTheJob = results.stream().map(WorkerApiTest::get).filter(status -> status == 200).count();
            long sawEmptyQueue = results.stream().map(WorkerApiTest::get).filter(status -> status == 204).count();

            assertThat(wonTheJob).as("작업 하나는 한 worker 만 가져간다").isEqualTo(1);
            assertThat(sawEmptyQueue).isEqualTo(3);
        }
    }

    // --- /api/internal/v1 별칭 (운영 BACKEND_URL 이 .../api 일 때) ---------------

    private static final String API_ALIAS = "/api/internal/v1/generation-jobs";

    @Test
    @DisplayName("/api 별칭도 worker 자격 없이는 401, 틀린 비밀값도 401, 사용자 세션도 401")
    void api_별칭_인증() {
        Res noHeaders = api().send("POST", API_ALIAS + "/claim", Map.of(), null);
        assertThat(noHeaders.status()).isEqualTo(401);
        assertThat(noHeaders.code()).isEqualTo("AUTH_REQUIRED");

        assertThat(worker("POST", API_ALIAS + "/claim", Map.of(), WORKER_ID, "wrong-secret", null).status())
                .isEqualTo(401);
        assertThat(api().send("POST", API_ALIAS + "/claim", Map.of(), api().newSession()).status())
                .isEqualTo(401);
    }

    @Test
    @DisplayName("/api 별칭: 빈 대기열은 404 가 아니라 204")
    void api_별칭_빈_대기열_204() {
        drainQueue();

        Res claimed = worker("POST", API_ALIAS + "/claim", Map.of(), WORKER_ID, WORKER_SECRET, null);

        assertThat(claimed.status()).isEqualTo(204);
    }

    @Test
    @DisplayName("/api 별칭: 작업을 집고 heartbeat·fail 까지 하며 worker 생존 기록을 남긴다")
    void api_별칭_claim_heartbeat_fail() {
        drainQueue();
        String jobId = queueJob();

        Res claimed = worker("POST", API_ALIAS + "/claim", Map.of(), WORKER_ID, WORKER_SECRET, null);

        assertThat(claimed.status()).isEqualTo(200);
        assertThat(claimed.body().get("jobId")).isEqualTo(jobId);
        String token = (String) claimed.body().get("leaseToken");
        assertThat(token).isNotBlank();
        assertThat(statusOf(jobId)).isEqualTo("PREPROCESSING");
        Map<String, Object> presence = jdbc.queryForMap(
                "SELECT last_action, current_job_id::text AS job FROM worker_heartbeats WHERE worker_id = ?", WORKER_ID);
        assertThat(presence).containsEntry("last_action", "CLAIM").containsEntry("job", jobId);

        Res beat = worker("POST", API_ALIAS + "/" + jobId + "/heartbeat",
                Map.of("status", "GENERATING", "progressPercent", 30), WORKER_ID, WORKER_SECRET, token);
        assertThat(beat.status()).isEqualTo(200);
        assertThat(beat.body().get("status")).isEqualTo("GENERATING");

        Res failed = worker("POST", API_ALIAS + "/" + jobId + "/fail",
                Map.of("errorCode", "WORKER_INTERNAL", "errorMessage", "alias", "retryable", false),
                WORKER_ID, WORKER_SECRET, token);
        assertThat(failed.status()).isEqualTo(200);
        assertThat(statusOf(jobId)).isEqualTo("FAILED");
    }

    @Test
    @DisplayName("기존 /internal/v1 경로도 그대로 동작한다")
    void 기존_내부_경로_유지() {
        drainQueue();
        assertThat(claim().status()).isEqualTo(204);
        String jobId = queueJob();
        assertThat(claim().body().get("jobId")).isEqualTo(jobId);
    }

    // --- heartbeat ---------------------------------------------------------

    @Test
    @DisplayName("heartbeat 로 진행 상태를 올리고 임대를 연장한다")
    void heartbeat_성공() {
        drainQueue();
        String jobId = queueJob();
        String token = (String) claim().body().get("leaseToken");

        Res beat = heartbeat(jobId, token, "GENERATING", 40);

        assertThat(beat.status()).isEqualTo(200);
        assertThat(beat.body().get("status")).isEqualTo("GENERATING");
        assertThat(beat.body().get("cancelRequested")).isEqualTo(false);
        assertThat(statusOf(jobId)).isEqualTo("GENERATING");
    }

    @Test
    @DisplayName("남의 임대 토큰으로는 작업을 건드릴 수 없다")
    void 잘못된_토큰은_409() {
        drainQueue();
        String jobId = queueJob();
        claim();

        Res beat = heartbeat(jobId, "not-a-real-lease-token", "GENERATING", 10);

        assertThat(beat.status()).isEqualTo(409);
        assertThat(beat.code()).isEqualTo("LEASE_INVALID");
    }

    @Test
    @DisplayName("다른 worker id 로는 남의 작업을 이어받을 수 없다")
    void 다른_worker는_409() {
        drainQueue();
        String jobId = queueJob();
        String token = (String) claim().body().get("leaseToken");

        Res beat = worker("POST", "/internal/v1/generation-jobs/" + jobId + "/heartbeat",
                Map.of("status", "GENERATING", "progressPercent", 10),
                "other-worker", WORKER_SECRET, token);

        assertThat(beat.status()).isEqualTo(401);   // 등록되지 않은 worker 는 인증에서 막힌다
    }

    @Test
    @DisplayName("임대가 만료되면 결과를 보고할 수 없다")
    void 만료된_임대는_409() {
        drainQueue();
        String jobId = queueJob();
        String token = (String) claim().body().get("leaseToken");
        expireLease(jobId);

        Res beat = heartbeat(jobId, token, "GENERATING", 10);

        assertThat(beat.status()).isEqualTo(409);
        assertThat(beat.code()).isEqualTo("LEASE_INVALID");
    }

    @Test
    @DisplayName("임대가 만료된 작업은 회수돼 다른 worker 가 가져간다")
    void 만료_후_재할당() {
        drainQueue();
        String jobId = queueJob();
        claim();
        expireLease(jobId);

        int reclaimed = recovery.reclaim();

        assertThat(reclaimed).isEqualTo(1);
        assertThat(statusOf(jobId)).isEqualTo("QUEUED");
        // 회수도 시스템 재시도다. backoff 가 지나기 전에는 집히지 않는다.
        assertThat(claim().status()).isEqualTo(204);
        passBackoff(jobId);
        Res second = claim();
        assertThat(second.status()).isEqualTo(200);
        assertThat(second.body().get("jobId")).isEqualTo(jobId);
    }

    @Test
    @DisplayName("스케줄러 진입점으로 회수해도 결과가 커밋된다")
    void 스케줄러_진입점도_커밋된다() {
        drainQueue();
        String jobId = queueJob();
        claim();
        expireLease(jobId);

        // 스케줄러가 부르는 바로 그 메서드를 프록시로 호출한다.
        // 이 메서드가 @Transactional 없이 reclaim() 을 자기호출하면 변경이 커밋되지 않는다
        // (ERROR_LOG ERR-20261019-012).
        recovery.recoverExpiredLeases();

        assertThat(statusOf(jobId)).isEqualTo("QUEUED");
    }

    @Test
    @DisplayName("재시도 예산을 다 쓴 작업은 회수할 때 TIMEOUT 으로 끝난다")
    void 예산_소진시_TIMEOUT() {
        drainQueue();
        String jobId = queueJob();
        claim();
        jdbc.update("UPDATE generation_jobs SET attempt_count = 2 WHERE id = ?::uuid", jobId);
        expireLease(jobId);

        recovery.reclaim();

        assertThat(statusOf(jobId)).isEqualTo("TIMEOUT");
    }

    @Test
    @DisplayName("사용자가 취소하면 heartbeat 응답으로 worker 에게 알린다")
    void 취소_요청_전달() {
        drainQueue();
        String session = api().newSession();
        String jobId = queueJob(session);
        String token = (String) claim().body().get("leaseToken");
        api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, session);

        Res beat = heartbeat(jobId, token, "GENERATING", 50);

        assertThat(beat.status()).isEqualTo(200);
        assertThat(beat.body().get("cancelRequested")).isEqualTo(true);
    }

    // --- complete ----------------------------------------------------------

    @Test
    @DisplayName("검사를 통과한 GLB 는 작업을 성공으로 끝낸다")
    void complete_성공() {
        drainQueue();
        String jobId = queueJob();
        Res claimed = claim();
        String token = (String) claimed.body().get("leaseToken");
        byte[] glb = uploadResults(claimed);

        Res done = complete(jobId, token, claimed, glb.length, 1000, "1.80", "1.45", "4.30");

        assertThat(done.status()).isEqualTo(200);
        assertThat(done.body().get("status")).isEqualTo("SUCCEEDED");
        assertThat(done.body().get("validationStatus")).isEqualTo("PASSED");
        assertThat(artifactStatusOf(jobId)).isEqualTo("PASSED");
    }

    @Test
    @DisplayName("GLB 가 아닌 파일은 검사에서 걸린다")
    void 깨진_GLB는_FAILED() {
        drainQueue();
        String jobId = queueJob();
        Res claimed = claim();
        String token = (String) claimed.body().get("leaseToken");
        byte[] junk = "이건 GLB 가 아닙니다".getBytes(StandardCharsets.UTF_8);
        uploadModel(claimed, junk);

        Res done = complete(jobId, token, claimed, junk.length, 1000, "1.80", "1.45", "4.30");

        assertThat(done.body().get("validationStatus")).isEqualTo("FAILED");
        assertThat(done.body().get("status")).isEqualTo("FAILED");
        assertThat(artifactStatusOf(jobId)).isEqualTo("FAILED");
    }

    @Test
    @DisplayName("검사에 떨어진 뒤 다시 만들면 artifact 는 새 결과 파일만 가리킨다")
    void 재생성_후_artifact는_새_파일을_가리킨다() {
        drainQueue();
        String session = api().newSession();
        String jobId = queueJob(session);
        Res first = claim();
        byte[] junk = "이건 GLB 가 아닙니다".getBytes(StandardCharsets.UTF_8);
        uploadModel(first, junk);
        complete(jobId, (String) first.body().get("leaseToken"), first, junk.length, 1000, "1.80", "1.45", "4.30");
        assertThat(artifactStatusOf(jobId)).isEqualTo("FAILED");

        Res retried = api().send("POST", "/api/v1/generation-jobs/" + jobId + "/retry", null, session);
        assertThat(retried.status()).isEqualTo(202);
        Res second = claim();
        assertThat(second.body().get("jobId")).isEqualTo(jobId);
        byte[] glb = uploadResults(second);
        Res done = complete(jobId, (String) second.body().get("leaseToken"), second,
                glb.length, 1000, "1.80", "1.45", "4.30");

        assertThat(done.body().get("validationStatus")).isEqualTo("PASSED");
        // 깨진 첫 결과가 PASSED artifact 로 저장 · 주행 · 거래에 쓰이면 안 된다.
        String modelFileId = jdbc.queryForObject(
                "SELECT model_file_id::text FROM generation_artifacts WHERE generation_job_id = ?::uuid",
                String.class, jobId);
        assertThat(modelFileId).isEqualTo(ticket(second, "model").get("fileId"));
        assertThat(modelFileId).isNotEqualTo(ticket(first, "model").get("fileId"));
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM generation_artifacts WHERE generation_job_id = ?::uuid",
                Integer.class, jobId)).isEqualTo(1);
    }

    @Test
    @DisplayName("폴리곤 상한을 넘으면 검사에서 걸린다")
    void 폴리곤_초과는_FAILED() {
        drainQueue();
        String jobId = queueJob();
        Res claimed = claim();
        String token = (String) claimed.body().get("leaseToken");
        byte[] glb = uploadResults(claimed);

        Res done = complete(jobId, token, claimed, glb.length, 80_001, "1.80", "1.45", "4.30");

        assertThat(done.body().get("validationStatus")).isEqualTo("FAILED");
        assertThat(done.list("validationFailures").toString()).contains("폴리곤");
    }

    @Test
    @DisplayName("차량 크기 범위를 벗어나면 검사에서 걸린다")
    void 크기_범위_밖은_FAILED() {
        drainQueue();
        String jobId = queueJob();
        Res claimed = claim();
        String token = (String) claimed.body().get("leaseToken");
        // 실제로 20m 짜리 모델을 올린다. 보고값만 바꾸면 "보고 불일치"로 걸려
        // 치수 범위 검사가 동작하는지 확인하지 못한다.
        byte[] glb = GlbFixtures.car(0.0, 20.0, 1.8, 1.45);
        uploadModel(claimed, glb);

        Res done = complete(jobId, token, claimed, glb.length, 1000, "1.80", "1.45", "20.00");

        assertThat(done.body().get("validationStatus")).isEqualTo("FAILED");
        assertThat(done.list("validationFailures").toString()).contains("길이");
    }

    @Test
    @DisplayName("보고한 크기가 실제와 다르면 검사에서 걸린다")
    void 보고_크기_불일치는_FAILED() {
        drainQueue();
        String jobId = queueJob();
        Res claimed = claim();
        String token = (String) claimed.body().get("leaseToken");
        byte[] glb = uploadResults(claimed);

        Res done = complete(jobId, token, claimed, glb.length + 999, 1000, "1.80", "1.45", "4.30");

        assertThat(done.body().get("validationStatus")).isEqualTo("FAILED");
        assertThat(done.list("validationFailures").toString()).contains("크기");
    }

    // --- fail --------------------------------------------------------------

    @Test
    @DisplayName("시스템 오류는 재시도 예산 안에서 다시 대기열로 간다")
    void 재시도_가능한_실패() {
        drainQueue();
        String jobId = queueJob();
        String token = (String) claim().body().get("leaseToken");

        Res failed = fail(jobId, token, "GPU_OOM", true);

        assertThat(failed.status()).isEqualTo(200);
        assertThat(failed.body().get("status")).isEqualTo("QUEUED");
        assertThat(((Number) failed.body().get("attemptCount")).intValue()).isEqualTo(1);
    }

    @Test
    @DisplayName("재시도 예산을 다 쓰면 실패로 끝난다")
    void 예산_소진된_실패() {
        drainQueue();
        String jobId = queueJob();
        String token = (String) claim().body().get("leaseToken");
        jdbc.update("UPDATE generation_jobs SET attempt_count = 2 WHERE id = ?::uuid", jobId);

        Res failed = fail(jobId, token, "GPU_OOM", true);

        assertThat(failed.body().get("status")).isEqualTo("FAILED");
        assertThat(statusOf(jobId)).isEqualTo("FAILED");
    }

    @Test
    @DisplayName("다시 시도해도 소용없는 오류는 바로 실패로 끝낸다")
    void 재시도_불가_실패() {
        drainQueue();
        String jobId = queueJob();
        String token = (String) claim().body().get("leaseToken");

        Res failed = fail(jobId, token, "BAD_INPUT_IMAGE", false);

        assertThat(failed.body().get("status")).isEqualTo("FAILED");
        assertThat(errorCodeOf(jobId)).isEqualTo("BAD_INPUT_IMAGE");
        assertThat(nextAttemptAtOf(jobId)).isNull();
    }

    @Test
    @DisplayName("시스템 재시도는 backoff 가 지나기 전에는 다시 집히지 않는다")
    void 재시도_backoff() {
        drainQueue();
        String jobId = queueJob();
        String token = (String) claim().body().get("leaseToken");

        Instant before = Instant.now();
        fail(jobId, token, "STORAGE_UNAVAILABLE", true);

        // 기본 retry-backoff 10s. 첫 재시도는 그만큼 뒤로 미룬다.
        Timestamp next = nextAttemptAtOf(jobId);
        assertThat(next).isNotNull();
        assertThat(next.toInstant()).isAfter(before.plusSeconds(5));
        assertThat(claim().status()).isEqualTo(204);

        passBackoff(jobId);
        Res again = claim();
        assertThat(again.status()).isEqualTo(200);
        assertThat(again.body().get("jobId")).isEqualTo(jobId);
        assertThat(((Number) again.body().get("attemptCount")).intValue()).isEqualTo(1);
        // 집은 뒤에는 재시도 시각이 남지 않는다.
        assertThat(nextAttemptAtOf(jobId)).isNull();
    }

    @Test
    @DisplayName("두 번째 시스템 재시도는 첫 번째보다 더 오래 기다린다")
    void 재시도_간격은_늘어난다() {
        drainQueue();
        String jobId = queueJob();
        fail(jobId, (String) claim().body().get("leaseToken"), "GPU_OUT_OF_MEMORY", true);
        Duration first = waitOf(jobId);
        passBackoff(jobId);
        fail(jobId, (String) claim().body().get("leaseToken"), "GPU_OUT_OF_MEMORY", true);
        Duration second = waitOf(jobId);

        assertThat(second).isGreaterThan(first);
        assertThat(statusOf(jobId)).isEqualTo("QUEUED");
    }

    @Test
    @DisplayName("worker 가 보낸 실패 단계는 형식을 검사한다")
    void 실패_단계_형식() {
        drainQueue();
        String jobId = queueJob();
        String token = (String) claim().body().get("leaseToken");

        Res bad = worker("POST", "/internal/v1/generation-jobs/" + jobId + "/fail",
                Map.of("errorCode", "OUTPUT_BOUNDS_INVALID", "errorMessage", "테스트",
                        "retryable", false, "failedStage", "glb check; drop table"),
                WORKER_ID, WORKER_SECRET, token);
        assertThat(bad.status()).isEqualTo(400);
        assertThat(statusOf(jobId)).isEqualTo("PREPROCESSING");

        Res ok = worker("POST", "/internal/v1/generation-jobs/" + jobId + "/fail",
                Map.of("errorCode", "OUTPUT_BOUNDS_INVALID", "errorMessage", "테스트",
                        "retryable", false, "failedStage", "GLB_CHECK"),
                WORKER_ID, WORKER_SECRET, token);
        assertThat(ok.status()).isEqualTo(200);
        assertThat(errorCodeOf(jobId)).isEqualTo("OUTPUT_BOUNDS_INVALID");
    }

    // --- 도우미 -------------------------------------------------------------

    private static int get(Future<Integer> future) {
        try {
            return future.get();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private Res claim() {
        return worker("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(),
                WORKER_ID, WORKER_SECRET, null);
    }

    private Res heartbeat(String jobId, String token, String status, int percent) {
        return worker("POST", "/internal/v1/generation-jobs/" + jobId + "/heartbeat",
                Map.of("status", status, "progressPercent", percent),
                WORKER_ID, WORKER_SECRET, token);
    }

    private Res fail(String jobId, String token, String errorCode, boolean retryable) {
        return worker("POST", "/internal/v1/generation-jobs/" + jobId + "/fail",
                Map.of("errorCode", errorCode, "errorMessage", "테스트", "retryable", retryable),
                WORKER_ID, WORKER_SECRET, token);
    }

    private Res complete(String jobId, String token, Res claimed, long fileSizeBytes,
            int polygonCount, String widthM, String heightM, String lengthM) {
        Map<String, Object> model = ticket(claimed, "model");
        Map<String, Object> thumbnail = ticket(claimed, "thumbnail");
        return worker("POST", "/internal/v1/generation-jobs/" + jobId + "/complete", Map.of(
                "modelFileId", model.get("fileId"),
                "thumbnailFileId", thumbnail.get("fileId"),
                "polygonCount", polygonCount,
                "fileSizeBytes", fileSizeBytes,
                "widthM", widthM, "heightM", heightM, "lengthM", lengthM,
                "metadata", Map.of("seed", 1234, "steps", 5)),
                WORKER_ID, WORKER_SECRET, token);
    }

    private Res worker(String method, String path, Object body,
            String workerId, String secret, String leaseToken) {
        return api().sendWithHeaders(method, path, body, headers(workerId, secret, leaseToken));
    }

    private static Map<String, String> headers(String workerId, String secret, String leaseToken) {
        Map<String, String> headers = new java.util.LinkedHashMap<>();
        headers.put("X-Worker-Id", workerId);
        headers.put("X-Worker-Secret", secret);
        if (leaseToken != null) {
            headers.put("X-Lease-Token", leaseToken);
        }
        return headers;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> ticket(Res claimed, String kind) {
        return (Map<String, Object>) claimed.child("upload").get(kind);
    }

    /** 모델 GLB 와 썸네일을 presigned URL 로 올리고 GLB 바이트를 돌려준다. */
    private byte[] uploadResults(Res claimed) {
        byte[] glb = GlbFixtures.car();
        uploadModel(claimed, glb);
        uploadTicket(ticket(claimed, "thumbnail"), pngBytes());
        return glb;
    }

    private void uploadModel(Res claimed, byte[] body) {
        uploadTicket(ticket(claimed, "model"), body);
    }

    @SuppressWarnings("unchecked")
    private void uploadTicket(Map<String, Object> ticket, byte[] body) {
        api().uploadTo((String) ticket.get("url"), (String) ticket.get("method"),
                (Map<String, String>) ticket.get("requiredHeaders"), body);
    }

    /** 대기 중인 작업이 남아 있으면 다른 테스트의 claim 이 섞인다. 매번 비우고 시작한다. */
    private void drainQueue() {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status = 'CANCELLED', finished_at = COALESCE(finished_at, now()),
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);
    }

    private String queueJob() {
        return queueJob(api().newSession());
    }

    /** 2·3단계 경로를 그대로 지나 QUEUED 작업을 하나 만든다. */
    @SuppressWarnings("unchecked")
    private String queueJob(String session) {
        byte[] png = pngBytes();
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), session);
        api().uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);

        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), session);
        if (created.status() != 202) {
            throw new IllegalStateException("작업 생성 실패: " + created.body());
        }
        return (String) created.body().get("jobId");
    }

    /** backoff 를 실제로 기다리지 않고 지난 것으로 만든다. */
    private void passBackoff(String jobId) {
        jdbc.update("UPDATE generation_jobs SET next_attempt_at = now() - interval '1 second'"
                + " WHERE id = ?::uuid", jobId);
    }

    private Timestamp nextAttemptAtOf(String jobId) {
        return jdbc.queryForObject("SELECT next_attempt_at FROM generation_jobs WHERE id = ?::uuid",
                Timestamp.class, jobId);
    }

    /** 재시도 요청 시각(heartbeat_at = requeue 시각)부터 next_attempt_at 까지 */
    private Duration waitOf(String jobId) {
        return jdbc.queryForObject("""
                SELECT EXTRACT(EPOCH FROM (next_attempt_at - heartbeat_at)) * 1000
                  FROM generation_jobs WHERE id = ?::uuid
                """, (rs, row) -> Duration.ofMillis(Math.round(rs.getDouble(1))), jobId);
    }

    private void expireLease(String jobId) {
        jdbc.update("UPDATE generation_jobs SET lease_expires_at = now() - interval '1 minute'"
                + " WHERE id = ?::uuid", jobId);
    }

    private String statusOf(String jobId) {
        return jdbc.queryForObject("SELECT status FROM generation_jobs WHERE id = ?::uuid", String.class, jobId);
    }

    private String errorCodeOf(String jobId) {
        return jdbc.queryForObject("SELECT error_code FROM generation_jobs WHERE id = ?::uuid", String.class, jobId);
    }

    private String artifactStatusOf(String jobId) {
        return jdbc.queryForObject(
                "SELECT validation_status FROM generation_artifacts WHERE generation_job_id = ?::uuid",
                String.class, jobId);
    }

    private static byte[] pngBytes() {
        try {
            BufferedImage image = new BufferedImage(48, 32, BufferedImage.TYPE_INT_RGB);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(image, "png", out);
            return out.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
