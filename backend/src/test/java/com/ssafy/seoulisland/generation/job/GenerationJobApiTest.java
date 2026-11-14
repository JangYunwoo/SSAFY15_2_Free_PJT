package com.ssafy.seoulisland.generation.job;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.Map;

import javax.imageio.ImageIO;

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
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 생성 작업 접수·조회·취소·재시도 계약.
 *
 * <p>입력 이미지는 2단계의 실제 업로드 경로(presign → PUT → finalize)를 그대로 지나
 * {@code CLEAN} 이 된 것만 쓴다. 검사를 통과하지 않은 파일이 작업에 끼지 못한다는 것이
 * 이 단계의 핵심 불변 조건이다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class GenerationJobApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    // --- 생성 --------------------------------------------------------------

    @Test
    @DisplayName("FRONT 사진 한 장으로 작업을 만든다")
    void FRONT_한장으로_생성() {
        String session = api().newSession();
        String front = uploadClean(session, 120, 80);

        Res created = createJob(session, List.of(input(front, "FRONT")));

        assertThat(created.status()).isEqualTo(202);
        assertThat(created.body().get("status")).isEqualTo("QUEUED");
        assertThat(((Number) created.body().get("attemptCount")).intValue()).isZero();
    }

    @Test
    @DisplayName("네 방향 사진으로 작업을 만든다")
    void 네방향_생성() {
        String session = api().newSession();
        List<Map<String, Object>> inputs = List.of(
                input(uploadClean(session, 60, 40), "FRONT"),
                input(uploadClean(session, 61, 40), "BACK"),
                input(uploadClean(session, 62, 40), "LEFT"),
                input(uploadClean(session, 63, 40), "RIGHT"));

        Res created = createJob(session, inputs);
        assertThat(created.status()).isEqualTo(202);

        Res detail = api().send("GET", "/api/v1/generation-jobs/" + created.body().get("jobId"), null, session);
        assertThat(detail.status()).isEqualTo(200);
        assertThat(detail.list("inputs")).hasSize(4);
    }

    @Test
    @DisplayName("작업이 만들어지면 worker 가 가져갈 outbox 이벤트가 함께 남는다")
    void 생성과_함께_outbox가_남는다() {
        String session = api().newSession();
        Res created = createJob(session, List.of(input(uploadClean(session, 50, 50), "FRONT")));

        Integer events = jdbc.queryForObject("""
                SELECT count(*) FROM outbox_events
                 WHERE aggregate_type = 'GENERATION_JOB' AND aggregate_id = ?::uuid
                   AND event_type = 'GENERATION_JOB_QUEUED' AND status = 'PENDING'
                """, Integer.class, created.body().get("jobId"));

        assertThat(events).isEqualTo(1);
    }

    // --- 입력 검증 ----------------------------------------------------------

    @Test
    @DisplayName("FRONT 가 없으면 거부한다")
    void FRONT_누락은_거부() {
        String session = api().newSession();

        Res created = createJob(session, List.of(input(uploadClean(session, 50, 50), "LEFT")));

        assertThat(created.status()).isEqualTo(400);
        assertThat(created.code()).isEqualTo("INVALID_VIEW_SET");
    }

    @Test
    @DisplayName("같은 방향을 두 번 넣으면 거부한다")
    void 방향_중복은_거부() {
        String session = api().newSession();

        Res created = createJob(session, List.of(
                input(uploadClean(session, 50, 50), "FRONT"),
                input(uploadClean(session, 51, 50), "FRONT")));

        assertThat(created.status()).isEqualTo(400);
        assertThat(created.code()).isEqualTo("INVALID_VIEW_SET");
    }

    @Test
    @DisplayName("같은 사진을 두 방향에 쓰면 거부한다")
    void 같은파일_재사용은_거부() {
        String session = api().newSession();
        String file = uploadClean(session, 50, 50);

        Res created = createJob(session, List.of(input(file, "FRONT"), input(file, "BACK")));

        assertThat(created.status()).isEqualTo(400);
        assertThat(created.code()).isEqualTo("INVALID_VIEW_SET");
    }

    @Test
    @DisplayName("남의 사진으로는 작업을 만들 수 없고 존재도 알려 주지 않는다")
    void 타인_파일은_404() {
        String owner = api().newSession();
        String stranger = api().newSession();
        String file = uploadClean(owner, 50, 50);

        Res created = createJob(stranger, List.of(input(file, "FRONT")));

        assertThat(created.status()).isEqualTo(404);
        assertThat(created.code()).isEqualTo("RESOURCE_NOT_FOUND");
    }

    @Test
    @DisplayName("검사를 통과하지 않은 사진은 쓸 수 없다")
    void CLEAN이_아니면_거부() {
        String session = api().newSession();
        String pending = presignOnly(session);     // 올리지도 finalize 하지도 않은 PENDING

        Res created = createJob(session, List.of(input(pending, "FRONT")));

        assertThat(created.status()).isEqualTo(422);
        assertThat(created.code()).isEqualTo("INVALID_STATE_TRANSITION");
        assertThat(created.details().get("notCleanFileIds").toString()).contains(pending);
    }

    @Test
    @DisplayName("사진을 한 장도 안 넣으면 거부한다")
    void 빈_입력은_거부() {
        Res created = createJob(api().newSession(), List.of());

        assertThat(created.status()).isEqualTo(400);
        assertThat(created.code()).isEqualTo("INVALID_REQUEST");
    }

    // --- 서버가 정하는 값 ----------------------------------------------------

    @Test
    @DisplayName("클라이언트가 모델·템플릿 버전을 보내도 서버 값이 쓰인다")
    void 클라이언트_입력은_무시된다() {
        String session = api().newSession();
        String front = uploadClean(session, 70, 70);

        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of(
                "vehicleTemplateCode", "seoul-car",
                "inputs", List.of(input(front, "FRONT")),
                // 아래는 서버가 정하는 값. 보내도 무시돼야 한다.
                "modelName", "조작된-모델",
                "modelVersion", "조작된-버전",
                "vehicleTemplateVersion", 999,
                "price", 0,
                "playerId", "00000000-0000-0000-0000-000000000000"), session);
        assertThat(created.status()).isEqualTo(202);

        Res detail = api().send("GET", "/api/v1/generation-jobs/" + created.body().get("jobId"), null, session);
        assertThat(detail.body().get("modelName")).isEqualTo("Hunyuan3D-2mv");
        assertThat(detail.body().get("modelVersion")).isNotEqualTo("조작된-버전");
        assertThat(((Number) detail.child("vehicleTemplate").get("version")).intValue()).isEqualTo(1);
    }

    @Test
    @DisplayName("없는 차량 템플릿 코드는 거부한다")
    void 없는_템플릿은_거부() {
        String session = api().newSession();
        String front = uploadClean(session, 50, 50);

        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of(
                "vehicleTemplateCode", "없는-템플릿",
                "inputs", List.of(input(front, "FRONT"))), session);

        assertThat(created.status()).isEqualTo(422);
        assertThat(created.code()).isEqualTo("INCOMPATIBLE_TEMPLATE");
    }

    // --- 동시 작업 제한 ------------------------------------------------------

    @Test
    @DisplayName("진행 중인 작업이 있으면 새로 만들 수 없다")
    void 동시_작업_제한() {
        String session = api().newSession();
        createJob(session, List.of(input(uploadClean(session, 50, 50), "FRONT")));

        Res second = createJob(session, List.of(input(uploadClean(session, 51, 50), "FRONT")));

        assertThat(second.status()).isEqualTo(429);
        assertThat(second.code()).isEqualTo("GENERATION_LIMIT_EXCEEDED");
    }

    // --- 조회 --------------------------------------------------------------

    @Test
    @DisplayName("주인 조회에는 입력 그림 미리보기 주소가 실려 원본과 결과를 비교할 수 있다")
    void 입력_그림_미리보기() {
        String owner = api().newSession();
        String front = uploadClean(owner, 120, 80);
        Res created = createJob(owner, List.of(input(front, "FRONT")));

        Res detail = api().send("GET", "/api/v1/generation-jobs/" + created.body().get("jobId"), null, owner);

        assertThat(detail.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        Map<String, Object> in = (Map<String, Object>) detail.list("inputs").get(0);
        assertThat(in).containsEntry("fileId", front).containsEntry("viewRole", "FRONT");
        assertThat((String) in.get("previewUrl")).as("짧게 사는 signed URL").startsWith("http").contains("Signature");
    }

    @Test
    @DisplayName("남의 작업은 조회할 수 없다")
    void 타인_작업_조회는_404() {
        String owner = api().newSession();
        String stranger = api().newSession();
        Res created = createJob(owner, List.of(input(uploadClean(owner, 50, 50), "FRONT")));

        Res stolen = api().send("GET", "/api/v1/generation-jobs/" + created.body().get("jobId"), null, stranger);

        assertThat(stolen.status()).isEqualTo(404);
    }

    @Test
    @DisplayName("로그인하지 않으면 작업을 만들 수 없다")
    void 비로그인은_401() {
        Res created = createJob(null, List.of(input("00000000-0000-0000-0000-000000000000", "FRONT")));

        assertThat(created.status()).isEqualTo(401);
        assertThat(created.code()).isEqualTo("AUTH_REQUIRED");
    }

    // --- 취소 --------------------------------------------------------------

    @Test
    @DisplayName("대기 중인 작업은 바로 취소된다")
    void QUEUED_취소() {
        String session = api().newSession();
        Res created = createJob(session, List.of(input(uploadClean(session, 50, 50), "FRONT")));
        String jobId = (String) created.body().get("jobId");

        Res cancelled = api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, session);

        assertThat(cancelled.status()).isEqualTo(204);
        assertThat(statusOf(jobId)).isEqualTo("CANCELLED");
        assertThat(finishedAtSet(jobId)).isTrue();
    }

    @Test
    @DisplayName("실행 중인 작업은 취소 요청만 적어 두고 worker 가 멈춘다")
    void 실행중_취소는_요청만_남긴다() {
        String session = api().newSession();
        Res created = createJob(session, List.of(input(uploadClean(session, 50, 50), "FRONT")));
        String jobId = (String) created.body().get("jobId");
        jdbc.update("UPDATE generation_jobs SET status = 'GENERATING' WHERE id = ?::uuid", jobId);

        Res cancelled = api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, session);

        assertThat(cancelled.status()).isEqualTo(204);
        assertThat(statusOf(jobId)).isEqualTo("GENERATING");
        Res detail = api().send("GET", "/api/v1/generation-jobs/" + jobId, null, session);
        assertThat(detail.body().get("cancelRequested")).isEqualTo(true);
    }

    @Test
    @DisplayName("이미 끝난 작업은 취소할 수 없다")
    void 종료된_작업_취소는_422() {
        String session = api().newSession();
        Res created = createJob(session, List.of(input(uploadClean(session, 50, 50), "FRONT")));
        String jobId = (String) created.body().get("jobId");
        api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, session);

        Res again = api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, session);

        assertThat(again.status()).isEqualTo(422);
        assertThat(again.code()).isEqualTo("INVALID_STATE_TRANSITION");
    }

    // --- 재시도 ------------------------------------------------------------

    @Test
    @DisplayName("시스템 오류로 실패한 작업은 다시 돌릴 수 있다")
    void 실패한_작업_재시도() {
        String session = api().newSession();
        Res created = createJob(session, List.of(input(uploadClean(session, 50, 50), "FRONT")));
        String jobId = (String) created.body().get("jobId");
        markFailed(jobId);

        Res retried = api().send("POST", "/api/v1/generation-jobs/" + jobId + "/retry", null, session);

        assertThat(retried.status()).isEqualTo(202);
        assertThat(retried.body().get("status")).isEqualTo("QUEUED");
        assertThat(((Number) retried.body().get("userRetryCount")).intValue()).isEqualTo(1);
        // 사용자 재생성은 시스템 재시도 예산을 쓰지 않는다 (D-17)
        assertThat(((Number) retried.body().get("attemptCount")).intValue()).isZero();
    }

    @Test
    @DisplayName("사용자가 취소한 작업은 다시 돌릴 수 없다")
    void 취소된_작업_재시도는_409() {
        String session = api().newSession();
        Res created = createJob(session, List.of(input(uploadClean(session, 50, 50), "FRONT")));
        String jobId = (String) created.body().get("jobId");
        api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, session);

        Res retried = api().send("POST", "/api/v1/generation-jobs/" + jobId + "/retry", null, session);

        assertThat(retried.status()).isEqualTo(409);
        assertThat(retried.code()).isEqualTo("JOB_NOT_RETRYABLE");
    }

    @Test
    @DisplayName("다시 만들기 횟수를 모두 쓰면 거부한다")
    void 재시도_횟수_초과() {
        String session = api().newSession();
        Res created = createJob(session, List.of(input(uploadClean(session, 50, 50), "FRONT")));
        String jobId = (String) created.body().get("jobId");
        markFailed(jobId);
        jdbc.update("UPDATE generation_jobs SET user_retry_count = 3 WHERE id = ?::uuid", jobId);

        Res retried = api().send("POST", "/api/v1/generation-jobs/" + jobId + "/retry", null, session);

        assertThat(retried.status()).isEqualTo(429);
        assertThat(retried.code()).isEqualTo("GENERATION_LIMIT_EXCEEDED");
    }

    // --- 도우미 -------------------------------------------------------------

    private Res createJob(String session, List<Map<String, Object>> inputs) {
        return com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", inputs), session);
    }

    private static Map<String, Object> input(String fileId, String viewRole) {
        return Map.of("fileId", fileId, "viewRole", viewRole);
    }

    private String statusOf(String jobId) {
        return jdbc.queryForObject("SELECT status FROM generation_jobs WHERE id = ?::uuid", String.class, jobId);
    }

    private boolean finishedAtSet(String jobId) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT finished_at IS NOT NULL FROM generation_jobs WHERE id = ?::uuid", Boolean.class, jobId));
    }

    /** worker 내부 API 는 4단계라 여기서는 DB 로 실패 상태를 만든다. */
    private void markFailed(String jobId) {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status = 'FAILED', finished_at = now(),
                       error_code = 'WORKER_CRASHED', attempt_count = 2
                 WHERE id = ?::uuid
                """, jobId);
    }

    /** presign 만 하고 올리지 않은 PENDING 파일 */
    private String presignOnly(String session) {
        byte[] png = png(40, 40);
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), session);
        return (String) presign.body().get("fileId");
    }

    /** 2단계 업로드 경로를 그대로 지나 CLEAN 이 된 파일 id */
    @SuppressWarnings("unchecked")
    private String uploadClean(String session, int width, int height) {
        byte[] png = png(width, height);
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), session);
        if (presign.status() != 201) {
            throw new IllegalStateException("presign 실패: " + presign.body());
        }
        api().uploadTo((String) presign.body().get("uploadUrl"),
                (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"),
                png);
        String fileId = (String) presign.body().get("fileId");
        Res finalized = api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);
        if (finalized.status() != 200) {
            throw new IllegalStateException("finalize 실패: " + finalized.body());
        }
        return fileId;
    }

    private static byte[] png(int width, int height) {
        try {
            BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
            for (int x = 0; x < width; x++) {
                for (int y = 0; y < height; y++) {
                    image.setRGB(x, y, (x * 7 + y * 13) & 0xFFFFFF);
                }
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(image, "png", out);
            return out.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
