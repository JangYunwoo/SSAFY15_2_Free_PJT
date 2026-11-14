package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.generation.ops.RetentionCleanup;
import com.ssafy.seoulisland.generation.validation.GlbFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * MVP 3 전체 흐름 한 번에.
 *
 * <p>단계별 테스트는 각자의 경계만 본다. 이 테스트는 그 경계들이 실제로 이어 붙는지를 본다 —
 * 사진 한 장에서 시작해 내 차가 월드에 서는 데까지, 그리고 7일 뒤 정리가 돌아도
 * <b>산 차는 그대로 남는지</b>까지.
 *
 * <p>docs/mvp3 7단계의 20단계 시나리오를 그대로 따른다. AI 생성은 가중치가 없는 환경이라
 * worker 자리를 테스트가 대신한다(계약은 실제 worker 와 같은 `/internal/v1`).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class EndToEndFlowTest {

    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private com.ssafy.seoulisland.generation.worker.GenerationJobRecovery jobRecovery;

    @Autowired
    private RetentionCleanup cleanup;

    private ApiClient api;

    private final List<String> trail = new ArrayList<>();

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    private void step(int number, String what) {
        trail.add("%2d. %s".formatted(number, what));
    }

    @Test
    @DisplayName("사진 업로드부터 활성 차량까지, 그리고 정리 후에도 산 차는 남는다")
    void 전체_흐름() throws Exception {
        drainQueue();

        // 1) 사용자 생성·로그인
        String session = api().newSession();
        String playerId = (String) api().send("GET", "/api/v1/me", null, session).child("player").get("id");
        jdbc.update("UPDATE players SET coin_balance = 0 WHERE id = ?::uuid", playerId);
        step(1, "로그인 + 잔액 0");

        // 2~4) presign → 직접 업로드 → finalize
        byte[] photo = png(160, 90);
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", photo.length,
                "checksum", ApiClient.sha256(photo)), session);
        assertThat(presign.status()).isEqualTo(201);
        step(2, "presign 발급");

        assertThat(upload(presign.body(), photo)).isEqualTo(200);
        step(3, "Object Storage 직접 업로드");

        String fileId = (String) presign.body().get("fileId");
        Res finalized = api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);
        assertThat(finalized.body().get("scanStatus")).isEqualTo("CLEAN");
        assertThat(((Number) finalized.body().get("widthPx")).intValue()).isEqualTo(160);
        step(4, "finalize → CLEAN, 160x90 실측");

        // 5) 생성 작업
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), session);
        assertThat(created.status()).isEqualTo(202);
        String jobId = (String) created.body().get("jobId");
        assertThat(count("SELECT count(*) FROM outbox_events WHERE aggregate_id=?::uuid", jobId)).isEqualTo(1);
        step(5, "생성 작업 접수 (202) + outbox 발행");

        // 6) worker claim
        Res claimed = worker("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), null);
        assertThat(claimed.status()).isEqualTo(200);
        String lease = (String) claimed.body().get("leaseToken");
        assertThat(claimed.list("inputs")).hasSize(1);
        step(6, "worker claim + 임대 토큰");

        // 7~8) 생성 진행 + heartbeat
        byte[] glb = GlbFixtures.car();
        for (String status : List.of("GENERATING", "STYLING", "OPTIMIZING")) {
            Res beat = worker("POST", "/internal/v1/generation-jobs/" + jobId + "/heartbeat",
                    Map.of("status", status, "progressPercent", 50), lease);
            assertThat(beat.status()).isEqualTo(200);
            assertThat(beat.body().get("cancelRequested")).isEqualTo(false);
        }
        step(7, "AI 생성 (검증된 테스트 provider)");
        step(8, "heartbeat 3회, 취소 요청 없음");

        // 9) 결과 업로드
        Map<String, Object> model = ticket(claimed, "model");
        Map<String, Object> thumbnail = ticket(claimed, "thumbnail");
        uploadTicket(model, glb);
        uploadTicket(thumbnail, png(64, 64));
        step(9, "GLB·썸네일 presigned PUT");

        // 10~11) complete → 검사
        Res done = worker("POST", "/internal/v1/generation-jobs/" + jobId + "/complete", Map.of(
                "modelFileId", model.get("fileId"), "thumbnailFileId", thumbnail.get("fileId"),
                "polygonCount", 1000, "fileSizeBytes", glb.length,
                "widthM", "1.80", "heightM", "1.45", "lengthM", "4.30",
                "metadata", Map.of("seed", 1234, "steps", 5)), lease);
        assertThat(done.body().get("status")).isEqualTo("SUCCEEDED");
        step(10, "complete");
        assertThat(done.body().get("validationStatus")).isEqualTo("PASSED");
        step(11, "artifact 검사 PASSED");

        // 12~13) 사용자 조회 + 미리보기
        Res detail = api().send("GET", "/api/v1/generation-jobs/" + jobId, null, session);
        assertThat(detail.body().get("status")).isEqualTo("SUCCEEDED");
        step(12, "사용자 상태 조회");

        Map<String, Object> artifact = detail.child("artifact");
        String previewUrl = (String) artifact.get("previewUrl");
        assertThat(previewUrl).isNotBlank();
        assertThat(fetch(previewUrl)).isEqualTo(glb);
        step(13, "미리보기 URL 발급 + 실제 바이트 수신");

        // 14~16) 저장 (무료)
        String key = UUID.randomUUID().toString();
        Res saved = save(session, jobId, key);
        assertThat(saved.status()).isEqualTo(201);
        step(14, "Idempotency-Key 로 저장");

        assertThat(coinBalance(playerId)).isZero();
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid", playerId)).isZero();
        step(15, "0 냥으로 저장 (차감·원장 없음)");

        String assetId = (String) saved.body().get("assetId");
        assertThat(count("SELECT count(*) FROM vehicle_instances WHERE owned_asset_id=?::uuid", assetId)).isEqualTo(1);
        step(16, "차량 자산 생성");

        // 17~18) 내 차 목록 + 활성 차량
        Res assets = api().send("GET", "/api/v1/me/assets?type=VEHICLE", null, session);
        assertThat(assets.list("items")).hasSize(1);
        step(17, "내 차 목록 조회");

        String worldId = jdbc.queryForObject("SELECT id::text FROM worlds WHERE code='seoul-island'", String.class);
        Res selected = api().send("PUT", "/api/v1/me/worlds/" + worldId + "/active-vehicle",
                Map.of("vehicleAssetId", assetId), session);
        assertThat(selected.status()).isEqualTo(200);
        step(18, "활성 차량 선택");

        // 19) 같은 키 재요청
        Res replay = save(session, jobId, key);
        assertThat(replay.body()).isEqualTo(saved.body());
        assertThat(coinBalance(playerId)).isZero();
        step(19, "같은 키 재요청 → 같은 응답");

        // 20) 보존 정리 후에도 산 차는 남는다
        jdbc.update("UPDATE uploaded_files SET expires_at = ? WHERE expires_at IS NOT NULL",
                java.sql.Timestamp.from(Instant.now().minus(1, ChronoUnit.DAYS)));
        int purged = cleanup.purge(Instant.now());

        assertThat(purged).as("보존 기간이 지난 임시 파일은 지운다").isPositive();
        Integer purchasedPurged = jdbc.queryForObject("""
                SELECT count(*) FROM uploaded_files f
                  JOIN asset_files af ON af.uploaded_file_id = f.id
                 WHERE af.asset_id = ?::uuid AND f.purged_at IS NOT NULL
                """, Integer.class, assetId);
        assertThat(purchasedPurged).as("구매한 GLB·썸네일은 지우지 않는다").isZero();

        Res stillThere = api().send("GET", "/api/v1/me/assets?type=VEHICLE", null, session);
        Map<String, Object> item = (Map<String, Object>) stillThere.list("items").get(0);
        assertThat(fetch((String) item.get("glbUrl"))).as("정리 후에도 산 차는 내려받힌다").isEqualTo(glb);
        step(20, "만료 정리 후에도 구매 차량 유지");

        System.out.println("=== MVP 3 전체 흐름 ===\n" + String.join("\n", trail));
        assertThat(trail).hasSize(20);
    }

    @Test
    @DisplayName("생성 중 worker 가 사라져도 작업이 멈춰 있지 않는다")
    void worker가_죽으면_회수된다() {
        drainQueue();
        String session = api().newSession();
        String jobId = queueJob(session);
        worker("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), null);

        // worker 가 죽으면 heartbeat 가 끊기고 임대가 만료된다.
        jdbc.update("UPDATE generation_jobs SET lease_expires_at = now() - interval '1 minute'"
                + " WHERE id = ?::uuid", jobId);
        recovery();

        assertThat(statusOf(jobId)).isEqualTo("QUEUED");
        // 회수도 시스템 재시도라 retry-backoff 동안은 집히지 않는다 (V13). 기다리는 대신 시각을 당긴다.
        assertThat(worker("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), null).status())
                .isEqualTo(204);
        jdbc.update("UPDATE generation_jobs SET next_attempt_at = now() - interval '1 second'"
                + " WHERE id = ?::uuid", jobId);
        Res reclaimed = worker("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), null);
        assertThat(reclaimed.body().get("jobId")).isEqualTo(jobId);
    }

    @Test
    @DisplayName("사용자가 취소하면 worker 가 heartbeat 에서 알아차린다")
    void 사용자_취소가_전달된다() {
        drainQueue();
        String session = api().newSession();
        String jobId = queueJob(session);
        String lease = (String) worker("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), null)
                .body().get("leaseToken");

        api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, session);
        Res beat = worker("POST", "/internal/v1/generation-jobs/" + jobId + "/heartbeat",
                Map.of("status", "GENERATING", "progressPercent", 30), lease);

        assertThat(beat.body().get("cancelRequested")).isEqualTo(true);
    }

    @Test
    @DisplayName("서버가 다시 떠도 작업 상태는 DB 에 남아 있다")
    void 상태는_DB에_있다() {
        drainQueue();
        String session = api().newSession();
        String jobId = queueJob(session);

        // 메모리에 상태를 들고 있었다면 재조회로 알 수 없다. 조회가 DB 에서 나오는지 확인한다.
        Map<String, Object> row = jdbc.queryForMap(
                "SELECT status, progress_percent FROM generation_jobs WHERE id = ?::uuid", jobId);
        Res detail = api().send("GET", "/api/v1/generation-jobs/" + jobId, null, session);

        assertThat(detail.body().get("status")).isEqualTo(row.get("status"));
        assertThat(((Number) detail.body().get("progressPercent")).intValue())
                .isEqualTo(((Number) row.get("progress_percent")).intValue());
    }

    // --- 도우미 -------------------------------------------------------------

    private void recovery() {
        jobRecovery.recoverExpiredLeases();
    }

    private Res save(String session, String jobId, String key) {
        return api().sendWithHeaders("POST", "/api/v1/generation-jobs/" + jobId + "/save", null,
                Map.of("Idempotency-Key", key, "Cookie", session));
    }

    private Res worker(String method, String path, Object body, String lease) {
        Map<String, String> headers = new java.util.LinkedHashMap<>();
        headers.put("X-Worker-Id", WORKER_ID);
        headers.put("X-Worker-Secret", WORKER_SECRET);
        if (lease != null) {
            headers.put("X-Lease-Token", lease);
        }
        return api().sendWithHeaders(method, path, body, headers);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> ticket(Res claimed, String kind) {
        return (Map<String, Object>) claimed.child("upload").get(kind);
    }

    @SuppressWarnings("unchecked")
    private int upload(Map<String, Object> presign, byte[] body) {
        return api().uploadTo((String) presign.get("uploadUrl"), (String) presign.get("method"),
                (Map<String, String>) presign.get("requiredHeaders"), body);
    }

    @SuppressWarnings("unchecked")
    private void uploadTicket(Map<String, Object> ticket, byte[] body) {
        api().uploadTo((String) ticket.get("url"), (String) ticket.get("method"),
                (Map<String, String>) ticket.get("requiredHeaders"), body);
    }

    private byte[] fetch(String url) throws Exception {
        return HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI.create(url)).GET().build(),
                HttpResponse.BodyHandlers.ofByteArray()).body();
    }

    @SuppressWarnings("unchecked")
    private String queueJob(String session) {
        byte[] photo = png(80, 60);
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", photo.length,
                "checksum", ApiClient.sha256(photo)), session);
        upload(presign.body(), photo);
        String fileId = (String) presign.body().get("fileId");
        api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), session);
        return (String) created.body().get("jobId");
    }

    private void drainQueue() {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status='CANCELLED', finished_at=COALESCE(finished_at, now()),
                       leased_by=NULL, lease_token_hash=NULL, lease_expires_at=NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);
    }

    private String statusOf(String jobId) {
        return jdbc.queryForObject("SELECT status FROM generation_jobs WHERE id = ?::uuid", String.class, jobId);
    }

    private long coinBalance(String playerId) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?::uuid", Long.class, playerId);
    }

    private int count(String sql, Object arg) {
        return jdbc.queryForObject(sql, Integer.class, arg);
    }

    private static byte[] png(int width, int height) {
        try {
            BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
            for (int x = 0; x < width; x++) {
                for (int y = 0; y < height; y++) {
                    image.setRGB(x, y, (x * 5 + y * 23) & 0xFFFFFF);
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
