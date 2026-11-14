package com.ssafy.seoulisland.generation.content;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.LinkedHashMap;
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
import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 8번 2단계 — 물고기 프로필: 운영자 미리 만들기 → 같은 대기열 · worker → 프로필 기준 검사 (LOD 2개)
 * → 관리자 2D·3D 비교 승인 → 승인본만 도감에.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class ContentAssetApiTest {

    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private ApiClient api() {
        return new ApiClient(port);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(api(), jdbc);
    }

    @Test
    @DisplayName("관리자가 아니면 물고기 미리 만들기를 할 수 없다")
    void 관리자만() {
        Who member = fx().member();
        Res denied = fx().call(member, "POST", "/api/v1/admin/generation/fish-jobs",
                Map.of("speciesCode", "ANCHOVY", "sourceFileId", UUID.randomUUID().toString(),
                        "sourceKind", "HAND_DRAWN"));
        assertThat(denied.status()).isEqualTo(403);
    }

    @Test
    @DisplayName("실제 사진 · 출처 없는 그림 · 없는 어종은 받지 않는다")
    void 입력_규칙() {
        Who admin = fx().admin();
        String file = upload(admin);

        Res photo = create(admin, Map.of("speciesCode", "ANCHOVY", "sourceFileId", file, "sourceKind", "PHOTO"));
        assertThat(photo.status()).isEqualTo(400);
        Res aiWithoutLicense = create(admin, Map.of("speciesCode", "ANCHOVY", "sourceFileId", file,
                "sourceKind", "AI_IMAGE", "prompt", "side view"));
        assertThat(aiWithoutLicense.status()).isEqualTo(400);
        Res unknown = create(admin, Map.of("speciesCode", "NOT_A_FISH", "sourceFileId", file, "sourceKind", "HAND_DRAWN"));
        assertThat(unknown.status()).isEqualTo(404);
    }

    @Test
    @DisplayName("미리 만들기 → worker 가 LOD 2개를 올림 → 승인 전에는 도감에 없고 승인하면 나온다")
    void 전체_흐름() {
        drainQueue();
        Who admin = fx().admin();
        long coinsBefore = coins(admin);
        String file = upload(admin);

        Res created = create(admin, aiFish(file));
        assertThat(created.status()).as(String.valueOf(created.body())).isEqualTo(202);
        String jobId = (String) created.body().get("jobId");
        String assetId = (String) created.body().get("assetId");
        assertThat(jdbc.queryForObject("SELECT profile_code FROM generation_jobs WHERE id = ?::uuid", String.class, jobId))
                .isEqualTo("FISH");
        // 같은 운영자가 여러 종을 한꺼번에 줄 세울 수 있다 (1인 1건 제한에서 빠짐)
        Res second = create(admin, Map.of("speciesCode", "MINNOW", "sourceFileId", upload(admin),
                "sourceKind", "HAND_DRAWN", "reason", "송사리"));
        assertThat(second.status()).isEqualTo(202);

        Res claimed = claim();
        assertThat(claimed.status()).isEqualTo(200);
        assertThat(claimed.body().get("jobId")).isEqualTo(jobId);
        assertThat(claimed.body().get("jobType")).isEqualTo("IMAGE_TO_FISH");
        assertThat(claimed.body().get("vehicleTemplate")).isNull();
        assertThat(claimed.child("profile").get("code")).isEqualTo("FISH");
        assertThat(claimed.child("profile").get("limitConfig").toString()).contains("worldMaxFileSizeBytes");
        assertThat(claimed.child("content").get("contentKey")).isEqualTo("ANCHOVY");
        assertThat(claimed.child("content").get("headHint")).isEqualTo("+X");
        assertThat(claimed.child("upload")).containsKeys("model", "thumbnail", "lod");

        // 몸길이 0.4m (X) · 높이 0.12m · 두께 0.08m (Z)
        byte[] fish = GlbFixtures.car(0.0, 0.08, 0.4, 0.12);
        upload(ticket(claimed, "model"), fish);
        upload(ticket(claimed, "lod"), fish);
        upload(ticket(claimed, "thumbnail"), png());
        Res completed = complete(claimed, fish.length, true);
        assertThat(completed.status()).as(String.valueOf(completed.body())).isEqualTo(200);
        assertThat(completed.body().get("status")).isEqualTo("SUCCEEDED");
        assertThat(completed.body().get("validationStatus")).isEqualTo("PASSED");

        Res pending = fx().call(admin, "GET", "/api/v1/admin/generation/content-assets/" + assetId, null);
        assertThat(pending.body().get("status")).isEqualTo("PENDING_REVIEW");
        assertThat((String) pending.body().get("modelSha256")).matches("[0-9a-f]{64}");
        assertThat(pending.body().get("sourceUrl")).as("2D 기준 그림").isNotNull();
        assertThat(pending.body().get("modelUrl")).as("3D 상세").isNotNull();
        assertThat(pending.body().get("lodUrl")).as("3D 월드 LOD").isNotNull();
        assertThat(pending.body().get("prompt")).isEqualTo("side view of an anchovy, head pointing right");
        assertThat(pending.body().get("modelVersion")).isNotNull();
        assertThat(speciesInFishModels(admin)).doesNotContain("ANCHOVY");

        assertThat(fx().call(admin, "POST", "/api/v1/admin/generation/content-assets/" + assetId + "/approve", Map.of())
                .status()).as("사유 필수").isEqualTo(400);
        Res approved = fx().call(admin, "POST", "/api/v1/admin/generation/content-assets/" + assetId + "/approve",
                Map.of("reason", "2D 와 모양 · 색이 맞음"));
        assertThat(approved.status()).isEqualTo(200);
        assertThat(speciesInFishModels(admin)).contains("ANCHOVY");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM admin_actions WHERE action = 'GENERATION_CONTENT_APPROVE'"
                + " AND target_id = ?", Long.class, assetId)).isEqualTo(1L);
        assertThat(jdbc.queryForObject("SELECT reviewed_by FROM generated_content_assets WHERE id = ?::uuid",
                UUID.class, assetId)).isEqualTo(admin.playerId());
        assertThat(coins(admin)).as("냥을 쓰지 않는다").isEqualTo(coinsBefore);
        // 승인본 파일은 보존 정리 대상이 아니다
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM uploaded_files f JOIN generated_content_assets a
                  ON f.id IN (a.model_file_id, a.lod_file_id, a.source_file_id)
                 WHERE a.id = ?::uuid AND f.expires_at IS NOT NULL
                """, Long.class, assetId)).isZero();
    }

    @Test
    @DisplayName("월드 LOD 가 빠지면 검사에서 떨어지고 승인할 수 없다")
    void LOD_검사() {
        drainQueue();
        Who admin = fx().admin();
        Res created = create(admin, aiFish(upload(admin)));
        String assetId = (String) created.body().get("assetId");
        Res claimed = claim();
        byte[] fish = GlbFixtures.car(0.0, 0.08, 0.4, 0.12);
        upload(ticket(claimed, "model"), fish);
        upload(ticket(claimed, "thumbnail"), png());

        Res completed = complete(claimed, fish.length, false);

        assertThat(completed.body().get("validationStatus")).isEqualTo("FAILED");
        assertThat(completed.body().get("validationFailures").toString()).contains("월드 LOD");
        Res view = fx().call(admin, "GET", "/api/v1/admin/generation/content-assets/" + assetId, null);
        assertThat(view.body().get("status")).isEqualTo("FAILED");
        assertThat(fx().call(admin, "POST", "/api/v1/admin/generation/content-assets/" + assetId + "/approve",
                Map.of("reason", "x")).status()).isEqualTo(422);
    }

    @Test
    @DisplayName("사용자 차량 작업이 운영자 미리 만들기보다 먼저 집힌다")
    void 사용자_먼저() {
        drainQueue();
        Who admin = fx().admin();
        create(admin, aiFish(upload(admin)));
        Who member = fx().member();
        String vehicleJob = queueVehicle(member);

        Res claimed = claim();

        assertThat(claimed.body().get("jobId")).isEqualTo(vehicleJob);
        assertThat(claimed.body().get("jobType")).isEqualTo("IMAGE_TO_VEHICLE");
    }

    // --- 도우미 -------------------------------------------------------------

    private Map<String, Object> aiFish(String file) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("speciesCode", "anchovy");
        body.put("sourceFileId", file);
        body.put("sourceKind", "AI_IMAGE");
        body.put("prompt", "side view of an anchovy, head pointing right");
        body.put("promptVersion", "fish-2d-v1");
        body.put("imageModel", "test-image-model 1.0");
        body.put("imageModelLicense", "test-only");
        body.put("imageSeed", 42);
        body.put("reason", "도감 1차");
        return body;
    }

    private Res create(Who admin, Map<String, Object> body) {
        return fx().call(admin, "POST", "/api/v1/admin/generation/fish-jobs", body);
    }

    @SuppressWarnings("unchecked")
    private List<String> speciesInFishModels(Who who) {
        Res models = api().send("GET", "/api/v1/fish-models", null, who.cookie());
        assertThat(models.status()).isEqualTo(200);
        return models.list("models").stream().map(m -> (String) ((Map<String, Object>) m).get("contentKey")).toList();
    }

    private long coins(Who who) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, who.playerId());
    }

    @SuppressWarnings("unchecked")
    private String upload(Who who) {
        byte[] png = png();
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length, "checksum", ApiClient.sha256(png)), who.cookie());
        api().uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, who.cookie());
        return fileId;
    }

    private String queueVehicle(Who who) {
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", upload(who), "viewRole", "FRONT"))), who.cookie());
        assertThat(created.status()).as(String.valueOf(created.body())).isEqualTo(202);
        return (String) created.body().get("jobId");
    }

    private Res claim() {
        return api().sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), workerHeaders(null));
    }

    private Res complete(Res claimed, long size, boolean withLod) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("modelFileId", ticket(claimed, "model").get("fileId"));
        body.put("thumbnailFileId", ticket(claimed, "thumbnail").get("fileId"));
        body.put("polygonCount", 2000);
        body.put("fileSizeBytes", size);
        body.put("widthM", "0.4");
        body.put("heightM", "0.12");
        body.put("lengthM", "0.08");
        body.put("metadata", Map.of("profile", "FISH"));
        if (withLod) {
            body.put("lodFileId", ticket(claimed, "lod").get("fileId"));
            body.put("lodPolygonCount", 500);
            body.put("lodFileSizeBytes", size);
        }
        return api().sendWithHeaders("POST", "/internal/v1/generation-jobs/" + claimed.body().get("jobId") + "/complete",
                body, workerHeaders((String) claimed.body().get("leaseToken")));
    }

    private static Map<String, String> workerHeaders(String leaseToken) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("X-Worker-Id", WORKER_ID);
        headers.put("X-Worker-Secret", WORKER_SECRET);
        if (leaseToken != null) {
            headers.put("X-Lease-Token", leaseToken);
        }
        return headers;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> ticket(Res claimed, String kind) {
        return (Map<String, Object>) claimed.child("upload").get(kind);
    }

    @SuppressWarnings("unchecked")
    private void upload(Map<String, Object> ticket, byte[] body) {
        api().uploadTo((String) ticket.get("url"), (String) ticket.get("method"),
                (Map<String, String>) ticket.get("requiredHeaders"), body);
    }

    private void drainQueue() {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status = 'CANCELLED', finished_at = COALESCE(finished_at, now()),
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);
    }

    private static byte[] png() {
        try {
            BufferedImage image = new BufferedImage(128, 96, BufferedImage.TYPE_INT_ARGB);
            for (int x = 20; x < 108; x++) {
                for (int y = 30; y < 66; y++) {
                    image.setRGB(x, y, 0xff3366aa);
                }
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(image, "png", out);
            return out.toByteArray();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
