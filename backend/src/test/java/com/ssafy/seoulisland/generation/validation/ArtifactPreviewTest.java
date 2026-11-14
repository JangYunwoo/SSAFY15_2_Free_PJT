package com.ssafy.seoulisland.generation.validation;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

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
 * 검사 결과와 미리보기 노출 규칙.
 *
 * <p>지키려는 것: <b>검사를 통과한 결과만 볼 수 있다.</b> 거부된 파일은 주소를 아는 것만으로도
 * 열 수 있으면 안 되고, 저장 키는 어떤 응답에도 나가지 않는다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class ArtifactPreviewTest {

    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";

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
    @DisplayName("검사를 통과하면 짧게 사는 미리보기 URL 을 준다")
    void 통과하면_미리보기_발급() {
        String session = api().newSession();
        String jobId = runJob(session, GlbFixtures.car(), true);

        Res detail = api().send("GET", "/api/v1/generation-jobs/" + jobId, null, session);
        Map<String, Object> artifact = (Map<String, Object>) detail.body().get("artifact");

        assertThat(detail.body().get("status")).isEqualTo("SUCCEEDED");
        assertThat(artifact.get("validationStatus")).isEqualTo("PASSED");
        assertThat((String) artifact.get("previewUrl")).isNotBlank();
        assertThat((String) artifact.get("thumbnailUrl")).isNotBlank();
        assertThat((String) artifact.get("previewUrlExpiresAt")).isNotBlank();
        assertThat((String) artifact.get("expiresAt")).as("저장 전 결과는 보존 기한이 있다").isNotBlank();
    }

    @Test
    @DisplayName("미리보기 URL 로 실제 GLB 를 받을 수 있다")
    void 미리보기_URL이_동작한다() throws Exception {
        String session = api().newSession();
        byte[] glb = GlbFixtures.car();
        String jobId = runJob(session, glb, true);

        Res detail = api().send("GET", "/api/v1/generation-jobs/" + jobId, null, session);
        String previewUrl = (String) ((Map<String, Object>) detail.body().get("artifact")).get("previewUrl");

        HttpResponse<byte[]> fetched = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI.create(previewUrl)).GET().build(),
                HttpResponse.BodyHandlers.ofByteArray());

        assertThat(fetched.statusCode()).isEqualTo(200);
        assertThat(fetched.body()).isEqualTo(glb);
    }

    @Test
    @DisplayName("검사에 걸린 결과에는 미리보기를 주지 않는다")
    void 실패하면_미리보기_없음() {
        String session = api().newSession();
        String jobId = runJob(session, "GLB 아님".getBytes(StandardCharsets.UTF_8), false);

        Res detail = api().send("GET", "/api/v1/generation-jobs/" + jobId, null, session);
        Map<String, Object> artifact = (Map<String, Object>) detail.body().get("artifact");

        assertThat(detail.body().get("status")).isEqualTo("FAILED");
        assertThat(artifact.get("validationStatus")).isEqualTo("FAILED");
        assertThat(artifact.get("previewUrl")).isNull();
        assertThat(artifact.get("thumbnailUrl")).isNull();
    }

    @Test
    @DisplayName("검사 보고서에 서버가 직접 잰 값과 거부 사유가 남는다")
    void 검사_보고서가_남는다() {
        String session = api().newSession();
        String jobId = runJob(session, GlbFixtures.car(0.5, 4.3, 1.8, 1.45), false);

        Res detail = api().send("GET", "/api/v1/generation-jobs/" + jobId, null, session);
        Map<String, Object> report =
                (Map<String, Object>) ((Map<String, Object>) detail.body().get("artifact")).get("validationReport");

        assertThat(report.get("passed")).isEqualTo(false);
        assertThat(report.get("failures").toString()).contains("바닥");
        assertThat(report).containsKey("measured");
        assertThat(report).containsKey("checked");
        assertThat(report.get("generation").toString()).contains("seed");
    }

    @Test
    @DisplayName("응답 어디에도 저장 키가 나오지 않는다")
    void 저장키는_노출되지_않는다() {
        String session = api().newSession();
        String jobId = runJob(session, GlbFixtures.car(), true);

        Res detail = api().send("GET", "/api/v1/generation-jobs/" + jobId, null, session);

        assertThat(detail.body().toString()).doesNotContain("storageKey");
        // 경로 접두어가 그대로 보이면 키가 샌 것이다. signed URL 안의 경로는 예외 —
        // 그 쪽은 서명이 있어야만 쓸 수 있고 수명도 짧다.
        // 입력 그림 미리보기(previewUrl)도 signed URL 이라 같은 예외다. 그 밖의 입력 필드에는 경로가 없어야 한다
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> inputs = (List<Map<String, Object>>) detail.body().get("inputs");
        for (Map<String, Object> in : inputs) {
            Map<String, Object> rest = new java.util.LinkedHashMap<>(in);
            Object preview = rest.remove("previewUrl");
            assertThat(rest.toString()).doesNotContain("uploads/");
            assertThat(String.valueOf(preview)).contains("X-Amz-Signature").contains("X-Amz-Expires");
        }
    }

    @Test
    @DisplayName("남의 작업 결과는 볼 수 없다")
    void 타인_결과는_404() {
        String owner = api().newSession();
        String stranger = api().newSession();
        String jobId = runJob(owner, GlbFixtures.car(), true);

        Res stolen = api().send("GET", "/api/v1/generation-jobs/" + jobId, null, stranger);

        assertThat(stolen.status()).isEqualTo(404);
    }

    // --- 도우미 -------------------------------------------------------------

    /** 업로드 → 작업 생성 → worker claim → 결과 업로드 → complete 까지 한 번에 돌린다. */
    @SuppressWarnings("unchecked")
    private String runJob(String session, byte[] glb, boolean expectPassed) {
        drainQueue();
        String fileId = uploadClean(session);
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), session);
        String jobId = (String) created.body().get("jobId");

        Res claimed = api().sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(),
                workerHeaders(null));
        Map<String, Object> model = (Map<String, Object>) claimed.child("upload").get("model");
        Map<String, Object> thumbnail = (Map<String, Object>) claimed.child("upload").get("thumbnail");
        api().uploadTo((String) model.get("url"), (String) model.get("method"),
                (Map<String, String>) model.get("requiredHeaders"), glb);
        api().uploadTo((String) thumbnail.get("url"), (String) thumbnail.get("method"),
                (Map<String, String>) thumbnail.get("requiredHeaders"), png(64, 64));

        Res done = api().sendWithHeaders("POST", "/internal/v1/generation-jobs/" + jobId + "/complete", Map.of(
                "modelFileId", model.get("fileId"),
                "thumbnailFileId", thumbnail.get("fileId"),
                "polygonCount", 1000,
                "fileSizeBytes", glb.length,
                "widthM", "1.80", "heightM", "1.45", "lengthM", "4.30",
                "metadata", Map.of("seed", 1234, "steps", 5)),
                workerHeaders((String) claimed.body().get("leaseToken")));

        String expected = expectPassed ? "PASSED" : "FAILED";
        if (!expected.equals(done.body().get("validationStatus"))) {
            throw new IllegalStateException("예상과 다른 검사 결과: " + done.body());
        }
        return jobId;
    }

    private void drainQueue() {
        // 다른 테스트가 남긴 대기 작업을 집지 않도록 claim 전에 비운다.
        while (true) {
            Res claimed = api().sendWithHeaders("POST", "/internal/v1/generation-jobs/claim",
                    com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), workerHeaders(null));
            if (claimed.status() != 200) {
                return;
            }
            api().sendWithHeaders("POST",
                    "/internal/v1/generation-jobs/" + claimed.body().get("jobId") + "/fail",
                    Map.of("errorCode", "DRAINED", "errorMessage", "테스트 정리", "retryable", false),
                    workerHeaders((String) claimed.body().get("leaseToken")));
        }
    }

    private static Map<String, String> workerHeaders(String leaseToken) {
        Map<String, String> headers = new java.util.LinkedHashMap<>();
        headers.put("X-Worker-Id", WORKER_ID);
        headers.put("X-Worker-Secret", WORKER_SECRET);
        if (leaseToken != null) {
            headers.put("X-Lease-Token", leaseToken);
        }
        return headers;
    }

    @SuppressWarnings("unchecked")
    private String uploadClean(String session) {
        byte[] png = png(80, 60);
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), session);
        api().uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);
        return fileId;
    }

    private static byte[] png(int width, int height) {
        try {
            BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
            for (int x = 0; x < width; x++) {
                for (int y = 0; y < height; y++) {
                    image.setRGB(x, y, (x * 11 + y * 17) & 0xFFFFFF);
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
