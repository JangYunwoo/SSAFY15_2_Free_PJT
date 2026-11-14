package com.ssafy.seoulisland.analytics;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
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

import com.ssafy.seoulisland.generation.validation.GlbFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 분석 기록이 통째로 실패해도 생성 -> 완료 -> 저장 -> 운전 이벤트 전송이 모두 정상 응답한다.
 *
 * <p>쓰기 빈을 "항상 예외"로 바꿔 끼운다. 분석 테이블이 깨지거나 DB 쓰기가 거부되는 상황이다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AnalyticsFailureIsolationTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private AnalyticsEventWriter writer;

    private ApiClient api;

    @BeforeEach
    void brokenAnalytics() {
        when(writer.insert(any())).thenThrow(new IllegalStateException("analytics_events 쓰기 실패"));
        api = new ApiClient(port);
    }

    @Test
    @DisplayName("분석 기록이 실패해도 차량 생성·검사·저장·운전 이벤트 요청이 모두 성공한다")
    @SuppressWarnings("unchecked")
    void 기록_실패는_기능을_막지_않는다() {
        String session = api.newSession();
        String playerId = (String) api.send("GET", "/api/v1/me", null, session).child("player").get("id");
        jdbc.update("UPDATE players SET coin_balance = 1000 WHERE id = ?::uuid", playerId);
        jdbc.update("""
                UPDATE generation_jobs
                   SET status='CANCELLED', finished_at=COALESCE(finished_at, now()),
                       leased_by=NULL, lease_token_hash=NULL, lease_expires_at=NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);

        byte[] png = png();
        Res presign = api.send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length, "checksum", ApiClient.sha256(png)), session);
        api.uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api.send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);

        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api, Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), session);
        assertThat(created.status()).isEqualTo(202);
        String jobId = (String) created.body().get("jobId");

        Map<String, String> worker = Map.of("X-Worker-Id", "test-worker", "X-Worker-Secret", "test-worker-secret");
        Res claimed = api.sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), worker);
        Map<String, Object> model = (Map<String, Object>) claimed.child("upload").get("model");
        byte[] glb = GlbFixtures.car();
        api.uploadTo((String) model.get("url"), (String) model.get("method"),
                (Map<String, String>) model.get("requiredHeaders"), glb);
        Res done = api.sendWithHeaders("POST", "/internal/v1/generation-jobs/" + jobId + "/complete", Map.of(
                "modelFileId", model.get("fileId"),
                "polygonCount", 1000, "fileSizeBytes", glb.length,
                "widthM", "1.80", "heightM", "1.45", "lengthM", "4.30"),
                Map.of("X-Worker-Id", "test-worker", "X-Worker-Secret", "test-worker-secret",
                        "X-Lease-Token", (String) claimed.body().get("leaseToken")));
        assertThat(done.status()).isEqualTo(200);
        assertThat(done.body().get("status")).isEqualTo("SUCCEEDED");

        Res saved = api.sendWithHeaders("POST", "/api/v1/generation-jobs/" + jobId + "/save", null,
                Map.of("Idempotency-Key", UUID.randomUUID().toString(), "Cookie", session));
        assertThat(saved.status()).isEqualTo(201);

        Res poor = api.sendWithHeaders("POST", "/api/v1/generation-jobs/" + jobId + "/save", null,
                Map.of("Idempotency-Key", UUID.randomUUID().toString(), "Cookie", session));
        assertThat(poor.status()).as("실패 응답도 원래 오류 코드 그대로").isEqualTo(409);
        assertThat(poor.code()).isEqualTo("ALREADY_PURCHASED");

        Res drive = api.send("POST", "/api/v1/analytics/events", Map.of(
                "eventId", UUID.randomUUID().toString(), "eventName", "vehicle_drive_started",
                "vehicleAssetId", saved.body().get("assetId")), session);
        assertThat(drive.status()).isEqualTo(202);
        assertThat(drive.body().get("recorded")).isEqualTo(false);

        assertThat(jdbc.queryForObject("SELECT status FROM generation_jobs WHERE id = ?::uuid",
                String.class, jobId)).isEqualTo("SUCCEEDED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM analytics_events WHERE job_id = ?::uuid",
                Integer.class, jobId)).isZero();
    }

    private static byte[] png() {
        try {
            BufferedImage image = new BufferedImage(64, 48, BufferedImage.TYPE_INT_RGB);
            for (int x = 0; x < 64; x++) {
                for (int y = 0; y < 48; y++) {
                    image.setRGB(x, y, (x * 13 + y * 7) & 0xFFFFFF);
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
