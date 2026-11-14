package com.ssafy.seoulisland.generation.ops;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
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

import com.ssafy.seoulisland.generation.validation.GlbFixtures;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 보존 기간이 지난 임시 파일 정리.
 *
 * <p>지켜야 할 한 줄은 <b>산 차는 절대 지우지 않는다</b>이다. 나머지는 지워야 사용자
 * 사진이 스토리지에 영원히 남지 않는다 (docs/mvp.md:376).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class RetentionCleanupTest {

    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private RetentionCleanup cleanup;

    @Autowired
    private ObjectStorage storage;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }


    @Test
    @DisplayName("보존 기간이 지난 임시 파일은 실제 파일만 지우고 행은 남긴다")
    void 만료_임시파일_정리() {
        String session = api().newSession();
        String fileId = uploadClean(session);
        String key = storageKeyOf(fileId);
        expireAll();

        int purged = cleanup.purge(Instant.now());

        assertThat(purged).isPositive();
        assertThat(storage.head(key)).as("스토리지의 실제 사진은 사라진다").isEmpty();
        assertThat(count("SELECT count(*) FROM uploaded_files WHERE id=?::uuid", fileId))
                .as("계보를 위해 행은 남는다").isEqualTo(1);
        assertThat(purgedAt(fileId)).isNotNull();
    }

    @Test
    @DisplayName("정리를 다시 돌려도 같은 파일을 두 번 지우지 않는다")
    void 정리는_멱등하다() {
        String session = api().newSession();
        uploadClean(session);
        expireAll();
        cleanup.purge(Instant.now());

        int second = cleanup.purge(Instant.now());

        assertThat(second).isZero();
    }

    @Test
    @DisplayName("구매한 차의 GLB 는 정리 대상이 아니다")
    void 구매한_파일은_남는다() {
        String session = api().newSession();
        String playerId = (String) api().send("GET", "/api/v1/me", null, session).child("player").get("id");
        jdbc.update("UPDATE players SET coin_balance = 1000 WHERE id = ?::uuid", playerId);
        String assetId = buyVehicle(session);

        expireAll();
        cleanup.purge(Instant.now());

        Integer purgedOfAsset = jdbc.queryForObject("""
                SELECT count(*) FROM uploaded_files f
                  JOIN asset_files af ON af.uploaded_file_id = f.id
                 WHERE af.asset_id = ?::uuid AND f.purged_at IS NOT NULL
                """, Integer.class, assetId);
        assertThat(purgedOfAsset).isZero();

        // 실제 파일도 그대로 있어야 내 차 목록의 URL 이 동작한다.
        List<String> keys = jdbc.queryForList("""
                SELECT f.storage_key FROM uploaded_files f
                  JOIN asset_files af ON af.uploaded_file_id = f.id
                 WHERE af.asset_id = ?::uuid
                """, String.class, assetId);
        assertThat(keys).hasSize(2);
        keys.forEach(key -> assertThat(storage.head(key)).as(key).isPresent());
    }

    @Test
    @DisplayName("정리된 결과에는 미리보기 URL 을 주지 않는다")
    void 정리된_결과는_미리보기_없음() {
        String session = api().newSession();
        String jobId = finishedJob(session);
        expireAll();
        cleanup.purge(Instant.now());

        Res detail = api().send("GET", "/api/v1/generation-jobs/" + jobId, null, session);

        assertThat(detail.child("artifact").get("validationStatus")).isEqualTo("PASSED");
        assertThat(detail.child("artifact").get("previewUrl"))
                .as("파일이 없는데 주소만 주면 열었을 때 원인을 알 수 없다").isNull();
    }

    // --- 도우미 -------------------------------------------------------------

    private void expireAll() {
        jdbc.update("UPDATE uploaded_files SET expires_at = ? WHERE expires_at IS NOT NULL",
                java.sql.Timestamp.from(Instant.now().minus(1, ChronoUnit.DAYS)));
    }

    private String storageKeyOf(String fileId) {
        return jdbc.queryForObject("SELECT storage_key FROM uploaded_files WHERE id=?::uuid",
                String.class, fileId);
    }

    private Instant purgedAt(String fileId) {
        java.sql.Timestamp value = jdbc.queryForObject(
                "SELECT purged_at FROM uploaded_files WHERE id=?::uuid", java.sql.Timestamp.class, fileId);
        return value == null ? null : value.toInstant();
    }

    private int count(String sql, Object arg) {
        return jdbc.queryForObject(sql, Integer.class, arg);
    }

    @SuppressWarnings("unchecked")
    private String uploadClean(String session) {
        byte[] png = png();
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), session);
        api().uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);
        return fileId;
    }

    @SuppressWarnings("unchecked")
    private String finishedJob(String session) {
        drainQueue();
        String fileId = uploadClean(session);
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), session);
        String jobId = (String) created.body().get("jobId");

        Res claimed = worker("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), null);
        Map<String, Object> model = (Map<String, Object>) claimed.child("upload").get("model");
        Map<String, Object> thumbnail = (Map<String, Object>) claimed.child("upload").get("thumbnail");
        byte[] glb = GlbFixtures.car();
        api().uploadTo((String) model.get("url"), (String) model.get("method"),
                (Map<String, String>) model.get("requiredHeaders"), glb);
        api().uploadTo((String) thumbnail.get("url"), (String) thumbnail.get("method"),
                (Map<String, String>) thumbnail.get("requiredHeaders"), png());
        worker("POST", "/internal/v1/generation-jobs/" + jobId + "/complete", Map.of(
                "modelFileId", model.get("fileId"), "thumbnailFileId", thumbnail.get("fileId"),
                "polygonCount", 1000, "fileSizeBytes", glb.length,
                "widthM", "1.80", "heightM", "1.45", "lengthM", "4.30",
                "metadata", Map.of("seed", 1234)), (String) claimed.body().get("leaseToken"));
        return jobId;
    }

    private String buyVehicle(String session) {
        String jobId = finishedJob(session);
        Res saved = api().sendWithHeaders("POST", "/api/v1/generation-jobs/" + jobId + "/save", null,
                Map.of("Idempotency-Key", UUID.randomUUID().toString(), "Cookie", session));
        if (saved.status() != 201) {
            throw new IllegalStateException("저장 실패: " + saved.body());
        }
        return (String) saved.body().get("assetId");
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

    private void drainQueue() {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status='CANCELLED', finished_at=COALESCE(finished_at, now()),
                       leased_by=NULL, lease_token_hash=NULL, lease_expires_at=NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);
    }

    private static byte[] png() {
        try {
            BufferedImage image = new BufferedImage(48, 32, BufferedImage.TYPE_INT_RGB);
            for (int x = 0; x < 48; x++) {
                for (int y = 0; y < 32; y++) {
                    image.setRGB(x, y, (x * 3 + y * 29) & 0xFFFFFF);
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
