package com.ssafy.seoulisland.generation.job;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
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
import org.springframework.test.context.TestPropertySource;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 생성 대기열 backpressure (9/12).
 *
 * <p>worker 가 처리하는 속도보다 빨리 요청이 들어오면 대기열이 끝없이 길어진다. 상한을 넘으면
 * 접수하지 않고 503 + Retry-After 로 돌려보내고, 대기열이 줄면 다시 받는지 확인한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
@TestPropertySource(properties = "app.generation.max-queue-depth=2")
class QueueBackpressureTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    private ApiClient api;

    @BeforeEach
    void setUp() {
        api = new ApiClient(port);
        drainQueue();
    }

    @Test
    @DisplayName("대기열이 상한에 닿으면 새 생성 요청을 503 과 Retry-After 로 돌려보낸다")
    void 대기열이_가득_차면_503() throws Exception {
        assertThat(create(api.newSession()).status()).isEqualTo(202);
        assertThat(create(api.newSession()).status()).isEqualTo(202);

        String session = api.newSession();
        String fileId = uploadImage(session);
        HttpResponse<String> rejected = rawCreate(session, fileId);

        assertThat(rejected.statusCode()).isEqualTo(503);
        assertThat(rejected.body()).contains("GENERATION_QUEUE_FULL").contains("retryAfterSeconds");
        assertThat(rejected.headers().firstValue("Retry-After")).as("표준 헤더로도 다시 올 때를 알린다")
                .hasValueSatisfying(v -> assertThat(Long.parseLong(v)).isPositive());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM generation_jobs WHERE status = 'QUEUED'", Integer.class))
                .as("거절한 요청은 대기열에 들어가지 않는다").isEqualTo(2);
    }

    @Test
    @DisplayName("대기열이 줄면 다시 받는다 (일시 거절이지 영구 차단이 아니다)")
    void 대기열이_줄면_복구된다() throws Exception {
        create(api.newSession());
        create(api.newSession());
        String session = api.newSession();
        String fileId = uploadImage(session);
        assertThat(rawCreate(session, fileId).statusCode()).isEqualTo(503);

        // worker 가 하나를 가져가 대기열이 1 로 줄었다
        Res claimed = api.sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(),
                Map.of("X-Worker-Id", "test-worker", "X-Worker-Secret", "test-worker-secret"));
        assertThat(claimed.status()).isEqualTo(200);

        assertThat(rawCreate(session, fileId).statusCode()).isEqualTo(202);
    }

    // --- 도우미 -------------------------------------------------------------

    private Res create(String session) {
        String fileId = uploadImage(session);
        return com.ssafy.seoulisland.support.GenerationFixtures.submit(api, Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), session);
    }

    private HttpResponse<String> rawCreate(String session, String fileId) throws Exception {
        String body = "{\"inputs\":[{\"fileId\":\"" + fileId + "\",\"viewRole\":\"FRONT\"}]}";
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/generation-jobs"))
                .header("Content-Type", "application/json")
                .header("Cookie", session)
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();
        try (HttpClient client = HttpClient.newHttpClient()) {
            return client.send(request, HttpResponse.BodyHandlers.ofString());
        }
    }

    private void drainQueue() {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status='CANCELLED', finished_at=COALESCE(finished_at, now()),
                       leased_by=NULL, lease_token_hash=NULL, lease_expires_at=NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);
    }

    @SuppressWarnings("unchecked")
    private String uploadImage(String session) {
        byte[] png = png();
        Res presign = api.send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), session);
        api.uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api.send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);
        return fileId;
    }

    private static byte[] png() {
        try {
            BufferedImage image = new BufferedImage(64, 48, BufferedImage.TYPE_INT_RGB);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(image, "png", out);
            return out.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
