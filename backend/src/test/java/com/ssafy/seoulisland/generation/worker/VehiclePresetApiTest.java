package com.ssafy.seoulisland.generation.worker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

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
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import com.ssafy.seoulisland.vehicle.VehicleAiV2Access;
import com.ssafy.seoulisland.vehicle.VehicleSeatAccess;

/** 그림 모드 미리 만든 차 + 부위별 색 (1116). 틱은 멈춰 두고 completeDue() 를 직접 부른다 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.vehicle-preset.enabled=true", "app.vehicle-preset.delay-ms=0", "app.vehicle-preset.tick-ms=3600000",
        "app.vehicle-seat.appearance-enabled=true"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class VehiclePresetApiTest {

    @Value("${local.server.port}")
    private int port;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private VehiclePresetGeneration presets;
    @MockitoSpyBean
    private VehicleAiV2Access access;
    @MockitoBean
    private VehicleSeatAccess seatAccess;

    private ApiClient api;

    @BeforeEach
    void setUp() {
        api = new ApiClient(port);
        doReturn(true).when(access).allows(any());
        doReturn(true).when(seatAccess).allows(any());
        jdbc.update("DELETE FROM vehicle_worker_capabilities"); // GPU worker 가 없어도 된다
    }

    @Test
    @DisplayName("GPU worker 없이 그림 모드가 열리고, 접수한 작업은 서버가 맡아 미리 만든 차로 끝난다")
    @SuppressWarnings("unchecked")
    void 그림을_넣으면_미리_만든_차() {
        String session = api.newSession();
        Map<String, Object> ai = api.send("GET", "/api/v1/vehicle-creation/options", null, session).child("ai");
        assertThat(((Map<?, ?>) ai.get("modeAvailability")).get("GAME_DESIGN")).isEqualTo(true);
        assertThat(ai.get("presetModes")).isEqualTo(List.of("GAME_DESIGN"));

        String fileId = uploadClean(session, 140);
        String jobId = submit(session, fileId);
        assertThat(jdbc.queryForMap("SELECT status, leased_by FROM generation_jobs WHERE id=?::uuid", jobId))
                .containsEntry("status", "GENERATING").containsEntry("leased_by", VehiclePresetGeneration.WORKER_ID);

        // GPU worker 가 와도 집어 가지 못한다
        Map<String, String> worker = Map.of("X-Worker-Id", "test-worker", "X-Worker-Secret", "test-worker-secret");
        Res claim = api.sendWithHeaders("POST", "/internal/v1/generation-jobs/claim",
                com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), worker);
        // (같은 DB 를 쓰는 다른 테스트의 대기 작업은 집을 수 있다 — 이 작업만 그대로인지 본다)
        assertThat(claim.status()).isIn(200, 204);
        if (claim.status() == 200) assertThat(claim.body().get("jobId")).isNotEqualTo(jobId);
        assertThat(jdbc.queryForObject("SELECT leased_by FROM generation_jobs WHERE id=?::uuid", String.class, jobId))
                .isEqualTo(VehiclePresetGeneration.WORKER_ID);

        assertThat(presets.completeDue()).isEqualTo(1);
        Map<String, Object> job = api.send("GET", "/api/v1/generation-jobs/" + jobId, null, session).body();
        assertThat(job.get("status")).isEqualTo("SUCCEEDED");
        String report = jdbc.queryForObject("SELECT validation_report_json::text FROM generation_artifacts WHERE generation_job_id=?::uuid",
                String.class, jobId);
        assertThat(report.replace(" ", "")).contains("\"primaryPaint\":\"material-slot-v1\"").contains("\"passed\":true").contains("\"provider\":\"preset\"");
        String preset = jdbc.queryForObject("SELECT validation_report_json->'generation'->>'preset' FROM generation_artifacts WHERE generation_job_id=?::uuid",
                String.class, jobId);

        // 결과 화면 편집: 부위별 색 능력
        Res draft = api.send("GET", "/api/v1/me/vehicles/drafts/" + jobId + "/seat-editor", null, session);
        assertThat(draft.status()).as("%s", draft.body()).isEqualTo(200);
        assertThat(draft.body().get("partsEnabled")).isEqualTo(true);
        assertThat(draft.child("appearanceCapability").get("primaryPaint")).isEqualTo("material-slot-v1");
        assertThat((List<Object>) draft.child("appearanceCapability").get("slots")).contains("body", "trim");

        // 같은 그림이면 같은 차
        String again = submit(session, fileId);
        presets.completeDue();
        assertThat(jdbc.queryForObject("SELECT validation_report_json->'generation'->>'preset' FROM generation_artifacts WHERE generation_job_id=?::uuid",
                String.class, again)).isEqualTo(preset);

        // 저장 → 부위 색 저장 · 읽기
        Res saved = api.sendWithHeaders("POST", "/api/v1/generation-jobs/" + jobId + "/save", null,
                Map.of("Idempotency-Key", UUID.randomUUID().toString(), "Cookie", session));
        assertThat(saved.status()).as("%s", saved.body()).isIn(200, 201);
        String assetId = jdbc.queryForObject("SELECT owned_asset_id::text FROM generated_assets WHERE generation_job_id=?::uuid", String.class, jobId);
        assertThat(jdbc.queryForObject("SELECT appearance_capability_json->>'primaryPaint' FROM vehicle_instances WHERE owned_asset_id=?::uuid",
                String.class, assetId)).isEqualTo("material-slot-v1");

        Res painted = putSeat(session, assetId, 0, Map.of("primary", "#FF0000", "parts", Map.of("trim", "#00ff00")));
        assertThat(painted.status()).as("%s", painted.body()).isEqualTo(200);
        assertThat(painted.child("appearance").get("paint")).isEqualTo(Map.of("primary", "#FF0000", "parts", Map.of("trim", "#00FF00")));
        Res read = api.send("GET", "/api/v1/me/vehicles/" + assetId + "/seat", null, session);
        assertThat(read.child("appearance").get("paint")).isEqualTo(Map.of("primary", "#FF0000", "parts", Map.of("trim", "#00FF00")));

        Res glass = putSeat(session, assetId, 1, Map.of("primary", "#FF0000", "parts", Map.of("glass", "#000000")));
        assertThat(glass.status()).isEqualTo(400);
        assertThat(glass.code()).isEqualTo("INVALID_APPEARANCE");
    }

    @Test
    @DisplayName("기다리는 동안 취소하면 서버가 취소로 끝내고 차를 주지 않는다")
    void 취소() {
        String session = api.newSession();
        String jobId = submit(session, uploadClean(session, 150));
        assertThat(api.send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, session).status()).isIn(200, 202, 204);
        presets.completeDue();
        assertThat(jdbc.queryForObject("SELECT status FROM generation_jobs WHERE id=?::uuid", String.class, jobId)).isEqualTo("CANCELLED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM generation_artifacts WHERE generation_job_id=?::uuid", Long.class, jobId)).isZero();
    }

    @Test
    @DisplayName("차 8대가 리소스에 있고 같은 입력은 늘 같은 차를 고른다")
    void 같은_입력_같은_차_색인() {
        assertThat(VehiclePresetGeneration.index("a,b", 8)).isEqualTo(VehiclePresetGeneration.index("a,b", 8));
        assertThat(presets.presets()).hasSize(8);
        assertThat(presets.presets()).allSatisfy(p -> assertThat(p.slots()).contains("body").doesNotContain("glass"));
    }

    private String submit(String session, String fileId) {
        Res created = api.send("POST", "/api/v1/generation-jobs",
                Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT")), "mode", "GAME_DESIGN"), session);
        assertThat(created.status()).as("%s", created.body()).isEqualTo(202);
        return (String) created.body().get("jobId");
    }

    private Res putSeat(String session, String assetId, long revision, Map<String, Object> paint) {
        Map<String, Object> seat = Map.of("schemaVersion", 1, "position", List.of(0, 1.2, 0), "yawDegrees", 0, "avatarScale", .7);
        Map<String, Object> body = new HashMap<>();
        body.put("expectedRevision", revision);
        body.put("seat", seat);
        body.put("appearance", Map.of("schemaVersion", 1, "paint", paint, "seat", seat));
        return api.send("PUT", "/api/v1/me/vehicles/" + assetId + "/seat", body, session);
    }

    @SuppressWarnings("unchecked")
    private String uploadClean(String session, int width) {
        byte[] png = png(width, 80);
        Res presign = api.send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length, "checksum", ApiClient.sha256(png)), session);
        api.uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api.send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);
        return fileId;
    }

    private static byte[] png(int width, int height) {
        try {
            BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
            for (int x = 0; x < width; x++) for (int y = 0; y < height; y++) image.setRGB(x, y, (x * 7 + y * 13) & 0xFFFFFF);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(image, "png", out);
            return out.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
