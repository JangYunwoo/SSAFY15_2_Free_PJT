package com.ssafy.seoulisland.generation.job;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

import com.ssafy.seoulisland.generation.validation.GlbFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import com.ssafy.seoulisland.vehicle.VehicleAiV2Access;

/**
 * AI 자동차 2단계: 생성 모드(LEGACY · GAME_DESIGN · REALISTIC_PHOTO)가 접수 → 조회 · 복구 → 재시도 → worker claim →
 * 결과 lineage 까지 같은 값으로 이어지는지.
 *
 * <p>테스트 설정은 베타가 꺼져 있다(운영 기본값). 베타 대상 경로는 {@link VehicleAiV2Access} 를 감싸 "허용" 으로 바꿔 본다.
 * 허용 목록 해석 자체는 {@code VehicleAiV2AccessTest} 가 본다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class GenerationModeApiTest {

    /** application-test.yml 의 app.worker.credentials 와 같아야 한다. */
    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoSpyBean
    private VehicleAiV2Access access;

    private ApiClient api;

    @BeforeEach
    void setUp() {
        api = new ApiClient(port);
    }

    private void beta() {
        doReturn(true).when(access).allows(any());
    }

    // --- 진입 화면 설정 -------------------------------------------------------

    @Test
    @DisplayName("베타 대상이면 진입 화면 설정에 두 모드가 켜지고, 아니면 꺼진다")
    void 옵션_v2() {
        String session = api.newSession();
        assertThat(api.send("GET", "/api/v1/vehicle-creation/options", null, session).child("ai").get("v2"))
                .isEqualTo(Map.of("enabled", false, "modes", List.of()));

        beta();
        Map<String, Object> ai = api.send("GET", "/api/v1/vehicle-creation/options", null, session).child("ai");
        assertThat(ai.get("v2")).isEqualTo(Map.of("enabled", true, "modes", List.of("GAME_DESIGN", "REALISTIC_PHOTO")));
        assertThat(ai).as("기존 필드는 그대로").containsKeys("available", "costCoins", "estimatedSeconds");
    }

    // --- DB ----------------------------------------------------------------

    @Test
    @DisplayName("generation_mode 는 기본 LEGACY · null 금지 · 허용 값만")
    void DB_제약() {
        assertThat(jdbc.queryForObject("""
                SELECT column_default FROM information_schema.columns
                 WHERE table_name = 'generation_jobs' AND column_name = 'generation_mode'
                """, String.class)).contains("LEGACY");
        assertThat(jdbc.queryForObject("""
                SELECT is_nullable FROM information_schema.columns
                 WHERE table_name = 'generation_jobs' AND column_name = 'generation_mode'
                """, String.class)).isEqualTo("NO");
        String jobId = (String) create(api.newSession(), null).body().get("jobId");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> jdbc.update(
                "UPDATE generation_jobs SET generation_mode = 'ULTRA' WHERE id = ?::uuid", jobId))
                .hasMessageContaining("ck_generation_job_mode");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> jdbc.update(
                "UPDATE generation_jobs SET generation_mode = NULL WHERE id = ?::uuid", jobId))
                .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("모드 컬럼이 생기기 전 행(기본값으로 채워진 행)은 API 에서 LEGACY 로 읽힌다")
    void 기존_행은_LEGACY로_읽힌다() {
        String session = api.newSession();
        String jobId = (String) create(session, null).body().get("jobId");
        jdbc.update("UPDATE generation_jobs SET generation_mode = DEFAULT WHERE id = ?::uuid", jobId);

        assertThat(api.send("GET", "/api/v1/generation-jobs/" + jobId, null, session).body().get("mode"))
                .isEqualTo("LEGACY");
    }

    // --- 접수 --------------------------------------------------------------

    @Test
    @DisplayName("mode 를 보내지 않는 기존 요청은 LEGACY 로 저장 · 응답한다")
    void 기존_요청은_LEGACY() {
        String session = api.newSession();
        Res created = create(session, null);

        assertThat(created.status()).isEqualTo(202);
        assertThat(created.body().get("mode")).isEqualTo("LEGACY");
        String jobId = (String) created.body().get("jobId");
        assertThat(modeOf(jobId)).isEqualTo("LEGACY");
        assertThat(api.send("GET", "/api/v1/generation-jobs/" + jobId, null, session).body().get("mode"))
                .isEqualTo("LEGACY");
    }

    @Test
    @DisplayName("베타 대상은 GAME_DESIGN 으로 만들고, 상세 · DB 에 그대로 남는다")
    void 베타_GAME_DESIGN() {
        beta();
        String session = api.newSession();
        Res created = create(session, "GAME_DESIGN");

        assertThat(created.status()).isEqualTo(202);
        assertThat(created.body().get("mode")).isEqualTo("GAME_DESIGN");
        String jobId = (String) created.body().get("jobId");
        assertThat(modeOf(jobId)).isEqualTo("GAME_DESIGN");
        assertThat(api.send("GET", "/api/v1/generation-jobs/" + jobId, null, session).body().get("mode"))
                .isEqualTo("GAME_DESIGN");
    }

    @Test
    @DisplayName("베타 대상은 REALISTIC_PHOTO 로 만들 수 있다")
    void 베타_REALISTIC_PHOTO() {
        beta();
        String session = api.newSession();
        Res created = create(session, "REALISTIC_PHOTO");

        assertThat(created.status()).isEqualTo(202);
        assertThat(modeOf((String) created.body().get("jobId"))).isEqualTo("REALISTIC_PHOTO");
    }

    @Test
    @DisplayName("베타 대상이 아닌데 V2 모드를 직접 보내면 403 이고 작업이 생기지 않는다")
    void 비베타_V2_요청은_403() {
        String session = api.newSession();
        for (String mode : List.of("GAME_DESIGN", "REALISTIC_PHOTO")) {
            Res created = create(session, mode);
            assertThat(created.status()).isEqualTo(403);
            assertThat(created.code()).isEqualTo("GENERATION_MODE_NOT_ALLOWED");
        }
        assertThat(api.send("GET", "/api/v1/generation-jobs/recoverable", null, session).status()).isEqualTo(204);
    }

    @Test
    @DisplayName("모르는 mode 는 베타 대상이어도 400 이다")
    void 잘못된_mode는_400() {
        beta();
        String session = api.newSession();
        for (String mode : List.of("ULTRA", "LEGACY; DROP TABLE", "game-design")) {
            Res created = create(session, mode);
            assertThat(created.status()).as(mode).isEqualTo(400);
            assertThat(created.code()).isEqualTo("INVALID_REQUEST");
        }
    }

    @Test
    @DisplayName("명시한 LEGACY 는 누구나 쓸 수 있다 (예전 화면과 같다)")
    void 명시한_LEGACY() {
        Res created = create(api.newSession(), "LEGACY");
        assertThat(created.status()).isEqualTo(202);
        assertThat(created.body().get("mode")).isEqualTo("LEGACY");
    }

    // --- 복구 · 재시도 ------------------------------------------------------

    @Test
    @DisplayName("새로고침 뒤 복구 응답에도 모드가 있다")
    void 복구에_mode() {
        beta();
        String session = api.newSession();
        String jobId = (String) create(session, "REALISTIC_PHOTO").body().get("jobId");

        Res recovered = api.send("GET", "/api/v1/generation-jobs/recoverable", null, session);
        assertThat(recovered.status()).isEqualTo(200);
        assertThat(recovered.body().get("jobId")).isEqualTo(jobId);
        assertThat(recovered.body().get("mode")).isEqualTo("REALISTIC_PHOTO");
    }

    @Test
    @DisplayName("다시 만들기(재시도)는 원래 모드를 지킨다 — 그 사이 베타가 꺼져도")
    void 재시도는_mode_유지() {
        beta();
        String session = api.newSession();
        String jobId = (String) create(session, "GAME_DESIGN").body().get("jobId");
        jdbc.update("""
                UPDATE generation_jobs
                   SET status = 'FAILED', finished_at = now(), error_code = 'WORKER_CRASHED', attempt_count = 2
                 WHERE id = ?::uuid
                """, jobId);
        org.mockito.Mockito.reset(access); // 롤백: 플래그 OFF

        Res retried = api.send("POST", "/api/v1/generation-jobs/" + jobId + "/retry", null, session);

        assertThat(retried.status()).isEqualTo(202);
        assertThat(retried.body().get("mode")).isEqualTo("GAME_DESIGN");
        assertThat(modeOf(jobId)).isEqualTo("GAME_DESIGN");
        assertThat(api.send("GET", "/api/v1/generation-jobs/" + jobId, null, session).body().get("mode"))
                .isEqualTo("GAME_DESIGN");
    }

    @Test
    @DisplayName("같은 키 재전송은 같은 작업, 같은 키에 다른 모드는 409")
    void 멱등_키와_mode() {
        beta();
        String session = api.newSession();
        String fileId = uploadClean(session);
        Map<String, String> headers = Map.of("Cookie", session, "Idempotency-Key", "mode-key-1");

        Res first = com.ssafy.seoulisland.support.GenerationFixtures.submitHeaders(api, body(fileId, "GAME_DESIGN"), headers);
        Res again = com.ssafy.seoulisland.support.GenerationFixtures.submitHeaders(api, body(fileId, "GAME_DESIGN"), headers);
        Res other = com.ssafy.seoulisland.support.GenerationFixtures.submitHeaders(api, body(fileId, "REALISTIC_PHOTO"), headers);

        assertThat(first.status()).isEqualTo(202);
        assertThat(again.status()).isEqualTo(202);
        assertThat(again.body().get("jobId")).isEqualTo(first.body().get("jobId"));
        assertThat(other.status()).isEqualTo(409);
        assertThat(other.code()).isEqualTo("IDEMPOTENCY_KEY_REUSED");
    }

    // --- worker ------------------------------------------------------------

    @Test
    @DisplayName("worker claim 에 모드가 가고, 결과 검사 보고(lineage)에 서버 모드가 남는다")
    void claim과_결과에_mode() {
        beta();
        drainQueue();
        String session = api.newSession();
        String jobId = (String) create(session, "REALISTIC_PHOTO").body().get("jobId");

        Res claimed = worker("/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), null);
        assertThat(claimed.status()).isEqualTo(200);
        assertThat(claimed.body().get("jobId")).isEqualTo(jobId);
        assertThat(claimed.body().get("generationMode")).isEqualTo("REALISTIC_PHOTO");

        String token = (String) claimed.body().get("leaseToken");
        byte[] glb = GlbFixtures.car();
        upload(ticket(claimed, "model"), glb);
        upload(ticket(claimed, "thumbnail"), png(48, 32));
        // worker 가 엉뚱한 값을 적어 보내도 서버 값이 정본이다
        Res done = worker("/internal/v1/generation-jobs/" + jobId + "/complete", Map.of(
                "modelFileId", ticket(claimed, "model").get("fileId"),
                "thumbnailFileId", ticket(claimed, "thumbnail").get("fileId"),
                "polygonCount", 1000, "fileSizeBytes", glb.length,
                "widthM", "1.80", "heightM", "1.45", "lengthM", "4.30",
                "metadata", Map.of("seed", 1234, "generationMode", "GAME_DESIGN", "sameSubjectConfirmed",true)), token);

        assertThat(done.status()).isEqualTo(200);
        assertThat(done.body().get("status")).isEqualTo("SUCCEEDED");
        String report = jdbc.queryForObject(
                "SELECT validation_report_json::text FROM generation_artifacts WHERE generation_job_id = ?::uuid",
                String.class, jobId);
        assertThat(report).contains("\"generationMode\": \"REALISTIC_PHOTO\"").doesNotContain("GAME_DESIGN");
        Map<String, Object> artifact = api.send("GET", "/api/v1/generation-jobs/" + jobId, null, session).child("artifact");
        @SuppressWarnings("unchecked")
        Map<String, Object> generation = (Map<String, Object>) ((Map<String, Object>) artifact.get("validationReport")).get("generation");
        assertThat(generation).containsEntry("generationMode", "REALISTIC_PHOTO").containsEntry("seed", 1234);
        assertThat(generation).doesNotContainKey("sameSubjectConfirmed");
    }

    @Test
    @DisplayName("기존(LEGACY) 작업도 claim 에 LEGACY 로 간다")
    void LEGACY_claim() {
        drainQueue();
        String jobId = (String) create(api.newSession(), null).body().get("jobId");

        Res claimed = worker("/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), null);
        assertThat(claimed.body().get("jobId")).isEqualTo(jobId);
        assertThat(claimed.body().get("generationMode")).isEqualTo("LEGACY");
    }

    // --- 도우미 -------------------------------------------------------------

    @Test
    void multiviewV2NeedsBooleanConfirmationBeforeCreatingAndRestoresItOnRead() {
        doReturn(true).when(access).allows(any());
        for (String mode : List.of("GAME_DESIGN","REALISTIC_PHOTO")) {
            String session=api.newSession();
            var request=new LinkedHashMap<String,Object>();
            request.put("mode",mode);
            request.put("inputs",List.of(Map.of("fileId",uploadClean(session),"viewRole","FRONT"),
                    Map.of("fileId",uploadClean(session),"viewRole","RIGHT")));
            assertThat(com.ssafy.seoulisland.support.GenerationFixtures.submit(api, request,session).status()).isEqualTo(400);
            for(Object invalid : List.of(false,"true",1)) {
                request.put("sameSubjectConfirmed",invalid);
                assertThat(com.ssafy.seoulisland.support.GenerationFixtures.submit(api, request,session).status()).isEqualTo(400);
            }
            request.put("sameSubjectConfirmed",true);
            var headers=Map.of("Cookie",session,"Idempotency-Key",java.util.UUID.randomUUID().toString());
            var accepted=com.ssafy.seoulisland.support.GenerationFixtures.submitHeaders(api, request,headers);
            assertThat(accepted.status()).isEqualTo(202);
            String id=(String)accepted.body().get("jobId");
            assertThat(com.ssafy.seoulisland.support.GenerationFixtures.submitHeaders(api, request,headers).body().get("jobId")).isEqualTo(id);
            request.put("sameSubjectConfirmed",false);
            assertThat(com.ssafy.seoulisland.support.GenerationFixtures.submitHeaders(api, request,headers).status()).isEqualTo(409);
            assertThat(api.send("GET","/api/v1/generation-jobs/"+id,null,session).body()).containsEntry("sameSubjectConfirmed",true);
            assertThat(jdbc.queryForObject("SELECT same_subject_confirmed FROM generation_jobs WHERE id=?::uuid",Boolean.class,id)).isTrue();
        }
    }

    private Res create(String session, String mode) {
        return com.ssafy.seoulisland.support.GenerationFixtures.submit(api, body(uploadClean(session), mode), session);
    }

    private static Map<String, Object> body(String fileId, String mode) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT")));
        if (mode != null) {
            body.put("mode", mode);
        }
        return body;
    }

    private String modeOf(String jobId) {
        return jdbc.queryForObject("SELECT generation_mode FROM generation_jobs WHERE id = ?::uuid", String.class, jobId);
    }

    private Res worker(String path, Object body, String leaseToken) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("X-Worker-Id", WORKER_ID);
        headers.put("X-Worker-Secret", WORKER_SECRET);
        if (leaseToken != null) {
            headers.put("X-Lease-Token", leaseToken);
        }
        return api.sendWithHeaders("POST", path, body, headers);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> ticket(Res claimed, String kind) {
        return (Map<String, Object>) claimed.child("upload").get(kind);
    }

    @SuppressWarnings("unchecked")
    private void upload(Map<String, Object> ticket, byte[] body) {
        api.uploadTo((String) ticket.get("url"), (String) ticket.get("method"),
                (Map<String, String>) ticket.get("requiredHeaders"), body);
    }

    /** 대기 중인 작업이 남아 있으면 다른 테스트의 claim 이 섞인다 (WorkerApiTest 와 같다). */
    private void drainQueue() {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status = 'CANCELLED', finished_at = COALESCE(finished_at, now()),
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);
    }

    @SuppressWarnings("unchecked")
    private String uploadClean(String session) {
        byte[] png = png(120 + (int) (Math.random() * 50), 80);
        Res presign = api.send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), session);
        if (presign.status() != 201) {
            throw new IllegalStateException("presign 실패: " + presign.body());
        }
        api.uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        Res finalized = api.send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);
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
