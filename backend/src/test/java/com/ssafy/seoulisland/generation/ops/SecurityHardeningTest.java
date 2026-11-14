package com.ssafy.seoulisland.generation.ops;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 남의 것을 건드릴 수 없는지, 그리고 서버 내부가 새지 않는지.
 *
 * <p>소유권 검사는 단계마다 따로 있지만 여기서 한 번에 모아 본다. 한 군데라도 빠지면
 * 작업 id 를 바꿔 가며 남의 차를 들여다볼 수 있기 때문이다.
 *
 * <p>"없음"이 아니라 "남의 것"일 때도 404 여야 한다. 403 을 주면 "그 id 는 존재한다"는
 * 사실이 새어 나가, 번호를 훑어 남의 작업 수를 세는 것이 가능해진다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class SecurityHardeningTest {

    @Value("${local.server.port}")
    private int port;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    @Test
    @DisplayName("남의 생성 작업은 존재 자체를 알려 주지 않는다")
    void 남의_작업은_404() {
        String owner = api().newSession();
        String jobId = queueJob(owner);
        String stranger = api().newSession();

        assertThat(api().send("GET", "/api/v1/generation-jobs/" + jobId, null, stranger).status())
                .isEqualTo(404);
        assertThat(api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, stranger).status())
                .isEqualTo(404);
        assertThat(api().send("POST", "/api/v1/generation-jobs/" + jobId + "/retry", null, stranger).status())
                .isEqualTo(404);
    }

    @Test
    @DisplayName("남이 올린 파일로는 생성 작업을 만들 수 없다")
    void 남의_파일로는_생성_불가() {
        String owner = api().newSession();
        String fileId = uploadClean(owner);
        String stranger = api().newSession();

        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), stranger);

        assertThat(created.status()).isEqualTo(404);
    }

    @Test
    @DisplayName("남의 차를 내 월드의 활성 차량으로 지정할 수 없다")
    void 남의_차는_지정_불가() {
        String stranger = api().newSession();
        String worldId = "00000000-0000-0000-0000-000000000000";

        Res selected = api().send("PUT", "/api/v1/me/worlds/" + worldId + "/active-vehicle",
                Map.of("vehicleAssetId", UUID.randomUUID().toString()), stranger);

        assertThat(selected.status()).isEqualTo(404);
    }

    @Test
    @DisplayName("응답에 storage key 가 들어가지 않는다")
    void storage_key_미노출() {
        String session = api().newSession();
        byte[] png = png();
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), session);

        // 버킷 안 경로 규칙이 보이면 다른 사용자의 경로를 추측할 단서가 된다.
        assertThat(presign.body()).doesNotContainKeys("storageKey", "storage_key", "bucket", "key");
        String fileId = (String) presign.body().get("fileId");
        upload(presign.body(), png);
        Res finalized = api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);
        assertThat(finalized.body()).doesNotContainKeys("storageKey", "storage_key", "bucket", "key");
    }

    @Test
    @DisplayName("worker 자격 없이는 내부 API 에 닿을 수 없다")
    void worker_인증_없으면_401() {
        assertThat(api().sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), Map.of())
                .status()).isEqualTo(401);
        assertThat(api().sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(),
                Map.of("X-Worker-Id", "test-worker", "X-Worker-Secret", "wrong-secret")).status())
                .isEqualTo(401);
    }

    @Test
    @DisplayName("사용자 세션으로는 내부 API 에 닿을 수 없다")
    void 사용자_세션은_내부API_차단() {
        String session = api().newSession();

        Res claimed = api().sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(),
                Map.of("Cookie", session));

        assertThat(claimed.status()).isEqualTo(401);
    }

    @Test
    @DisplayName("오류 응답은 어디서 나오든 같은 모양이다")
    void 오류_형식_통일() {
        Res unauthenticated = api().send("GET", "/api/v1/me/assets", null, null);
        Res notFound = api().send("GET", "/api/v1/generation-jobs/" + UUID.randomUUID(), null, api().newSession());
        Res badRequest = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of()), api().newSession());

        for (Res response : List.of(unauthenticated, notFound, badRequest)) {
            assertThat(response.body())
                    .as("응답 %d".formatted(response.status()))
                    .containsKeys("code", "message", "requestId");
            assertThat(response.code()).isNotBlank();
            assertThat((String) response.body().get("requestId")).isNotBlank();
        }
    }

    @Test
    @DisplayName("헬스는 열려 있고 메트릭은 밖(프록시 헤더)에서는 관리자만 본다")
    void 운영_엔드포인트_노출_범위() {
        Map<String, String> proxied = Map.of("X-Forwarded-For", "203.0.113.9");
        assertThat(api().sendWithHeaders("GET", "/actuator/health", null, proxied).status()).isEqualTo(200);
        assertThat(api().sendWithHeaders("GET", "/actuator/metrics", null, proxied).status()).isEqualTo(401);
        assertThat(api().sendWithHeaders("GET", "/actuator/metrics", null,
                Map.of("X-Forwarded-For", "203.0.113.9", "Cookie", api().newSession())).status()).isEqualTo(403);
        // 서버 안 호출(EC2 스크립트 · 모니터링)은 헤더가 없다 → 그대로
        assertThat(api().send("GET", "/actuator/metrics", null, null).status()).isEqualTo(200);
    }

    // --- 도우미 -------------------------------------------------------------

    @SuppressWarnings("unchecked")
    private void upload(Map<String, Object> presign, byte[] body) {
        api().uploadTo((String) presign.get("uploadUrl"), (String) presign.get("method"),
                (Map<String, String>) presign.get("requiredHeaders"), body);
    }

    private String uploadClean(String session) {
        byte[] png = png();
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), session);
        upload(presign.body(), png);
        String fileId = (String) presign.body().get("fileId");
        api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);
        return fileId;
    }

    private String queueJob(String session) {
        String fileId = uploadClean(session);
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), session);
        return (String) created.body().get("jobId");
    }

    private static byte[] png() {
        try {
            BufferedImage image = new BufferedImage(40, 30, BufferedImage.TYPE_INT_RGB);
            for (int x = 0; x < 40; x++) {
                for (int y = 0; y < 30; y++) {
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
