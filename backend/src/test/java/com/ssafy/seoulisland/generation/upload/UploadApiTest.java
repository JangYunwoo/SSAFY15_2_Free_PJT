package com.ssafy.seoulisland.generation.upload;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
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

import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 업로드 presign · finalize 계약.
 *
 * <p>실제 서버 + 실제 S3 호환 스토리지로 돌린다. 핵심은 <b>finalize 가 클라이언트의 선언을
 * 믿지 않는다</b>는 것이다. 테스트 스토리지는 서명을 검증하지 않으므로, 클라이언트가 선언과
 * 다른 바이트를 올리는 상황을 그대로 만들어 서버가 잡아내는지 확인할 수 있다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class UploadApiTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {
    };

    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    // --- 정상 경로 ----------------------------------------------------------

    @Test
    @DisplayName("presign 으로 받은 주소에 올리고 finalize 하면 CLEAN 이 된다")
    void 정상_업로드() throws Exception {
        String session = login();
        byte[] png = encode("png", 120, 80);

        Res presign = presign(session, "image/png", png.length, sha256(png));
        assertThat(presign.status()).isEqualTo(201);
        assertThat(presign.body()).doesNotContainKey("storageKey");   // 저장 키는 밖으로 내보내지 않는다
        String fileId = (String) presign.body().get("fileId");

        assertThat(upload(presign, png)).isEqualTo(200);

        Res finalized = finalize(session, fileId);
        assertThat(finalized.status()).isEqualTo(200);
        assertThat(finalized.body().get("scanStatus")).isEqualTo("CLEAN");
        assertThat(finalized.body().get("mimeType")).isEqualTo("image/png");
        assertThat(((Number) finalized.body().get("sizeBytes")).longValue()).isEqualTo(png.length);
        assertThat(((Number) finalized.body().get("widthPx")).intValue()).isEqualTo(120);
        assertThat(((Number) finalized.body().get("heightPx")).intValue()).isEqualTo(80);
        assertThat((String) finalized.body().get("expiresAt")).isNotBlank();   // 7일 보존
    }

    @Test
    @DisplayName("finalize 를 두 번 불러도 같은 결과를 돌려준다")
    void 중복_finalize는_안전하다() throws Exception {
        String session = login();
        byte[] png = encode("png", 32, 32);
        Res presign = presign(session, "image/png", png.length, sha256(png));
        upload(presign, png);
        String fileId = (String) presign.body().get("fileId");

        Res first = finalize(session, fileId);
        Res second = finalize(session, fileId);

        assertThat(first.status()).isEqualTo(200);
        assertThat(second.status()).isEqualTo(200);
        assertThat(second.body()).isEqualTo(first.body());
    }

    // --- presign 단계 거부 ---------------------------------------------------

    @Test
    @DisplayName("PNG·JPEG·WebP 가 아닌 형식은 presign 부터 막는다")
    void 지원하지_않는_MIME() {
        Res presign = presign(login(), "image/gif", 1024, sha256("x".getBytes(StandardCharsets.UTF_8)));

        assertThat(presign.status()).isEqualTo(400);
        assertThat(presign.body().get("code")).isEqualTo("UNSUPPORTED_FILE");
    }

    @Test
    @DisplayName("한 장 크기 상한을 넘으면 presign 부터 막는다")
    void 크기_상한_초과() {
        long overLimit = 12L * 1024 * 1024 + 1;

        Res presign = presign(login(), "image/png", overLimit, sha256("x".getBytes(StandardCharsets.UTF_8)));

        assertThat(presign.status()).isEqualTo(400);
        assertThat(presign.body().get("code")).isEqualTo("UNSUPPORTED_FILE");
    }

    @Test
    @DisplayName("checksum 형식이 어긋나면 400 으로 막는다")
    void 잘못된_checksum_형식() {
        Res presign = presign(login(), "image/png", 1024, "not-a-sha256");

        assertThat(presign.status()).isEqualTo(400);
        assertThat(presign.body().get("code")).isEqualTo("INVALID_REQUEST");
    }

    @Test
    @DisplayName("로그인하지 않으면 presign 할 수 없다")
    void 비로그인_presign은_401() {
        Res presign = presign(null, "image/png", 1024, sha256("x".getBytes(StandardCharsets.UTF_8)));

        assertThat(presign.status()).isEqualTo(401);
        assertThat(presign.body().get("code")).isEqualTo("AUTH_REQUIRED");
    }

    // --- finalize 재검증 -----------------------------------------------------

    @Test
    @DisplayName("선언한 크기와 실제 올라간 크기가 다르면 거부하고 REJECTED 로 남긴다")
    void 크기_불일치() throws Exception {
        String session = login();
        byte[] declared = encode("png", 40, 40);
        byte[] actual = encode("png", 41, 41);       // 길이가 다른 다른 이미지

        Res presign = presign(session, "image/png", declared.length, sha256(declared));
        upload(presign, actual);
        String fileId = (String) presign.body().get("fileId");

        Res finalized = finalize(session, fileId);

        assertThat(finalized.status()).isEqualTo(400);
        assertThat(finalized.body().get("code")).isEqualTo("UNSUPPORTED_FILE");
        assertThat(scanStatusOf(fileId)).isEqualTo("REJECTED");
    }

    @Test
    @DisplayName("내용이 선언한 checksum 과 다르면 거부한다")
    void checksum_불일치() throws Exception {
        String session = login();
        byte[] actual = encode("png", 50, 50);
        byte[] other = actual.clone();
        other[other.length - 1] ^= 0x5A;             // 길이는 같고 내용만 다르게

        Res presign = presign(session, "image/png", actual.length, sha256(other));
        upload(presign, actual);
        String fileId = (String) presign.body().get("fileId");

        Res finalized = finalize(session, fileId);

        assertThat(finalized.status()).isEqualTo(400);
        assertThat(rejectReason(finalized)).contains("checksum");
        assertThat(scanStatusOf(fileId)).isEqualTo("REJECTED");
    }

    @Test
    @DisplayName("PNG 라고 선언하고 JPEG 을 올리면 거부한다")
    void 선언한_형식과_실제_형식이_다름() throws Exception {
        String session = login();
        byte[] jpeg = encode("jpg", 60, 60);

        Res presign = presign(session, "image/png", jpeg.length, sha256(jpeg));
        upload(presign, jpeg);
        String fileId = (String) presign.body().get("fileId");

        Res finalized = finalize(session, fileId);

        assertThat(finalized.status()).isEqualTo(400);
        assertThat(rejectReason(finalized)).contains("형식");
        assertThat(scanStatusOf(fileId)).isEqualTo("REJECTED");
    }

    @Test
    @DisplayName("이미지가 아닌 내용은 거부한다")
    void 이미지가_아님() {
        String session = login();
        byte[] notAnImage = "이건 이미지가 아니라 그냥 글자입니다".getBytes(StandardCharsets.UTF_8);

        Res presign = presign(session, "image/png", notAnImage.length, sha256(notAnImage));
        upload(presign, notAnImage);
        String fileId = (String) presign.body().get("fileId");

        Res finalized = finalize(session, fileId);

        assertThat(finalized.status()).isEqualTo(400);
        assertThat(scanStatusOf(fileId)).isEqualTo("REJECTED");
    }

    @Test
    @DisplayName("픽셀 수 상한을 넘는 이미지는 거부한다")
    void 해상도_상한_초과() {
        String session = login();
        // 5000x5000 = 2500만 픽셀 (상한 1600만). 머리글만 읽으므로 작은 파일로도 재현된다.
        byte[] huge = pngHeader(5000, 5000);

        Res presign = presign(session, "image/png", huge.length, sha256(huge));
        upload(presign, huge);
        String fileId = (String) presign.body().get("fileId");

        Res finalized = finalize(session, fileId);

        assertThat(finalized.status()).isEqualTo(400);
        assertThat(rejectReason(finalized)).contains("해상도");
        assertThat(scanStatusOf(fileId)).isEqualTo("REJECTED");
    }

    @Test
    @DisplayName("가로·세로가 최소 해상도보다 작은 이미지는 거부한다")
    void 해상도_하한_미달() throws Exception {
        String session = login();
        // application-test.yml 의 min-image-side-px 는 16. 64x8 은 세로가 모자란다.
        byte[] thin = encode("png", 64, 8);

        Res presign = presign(session, "image/png", thin.length, sha256(thin));
        upload(presign, thin);
        String fileId = (String) presign.body().get("fileId");

        Res finalized = finalize(session, fileId);

        assertThat(finalized.status()).isEqualTo(400);
        assertThat(rejectReason(finalized)).contains("해상도가 너무 작음");
        assertThat(scanStatusOf(fileId)).isEqualTo("REJECTED");
    }

    @Test
    @DisplayName("한 번 거부된 파일은 다시 finalize 할 수 없다")
    void 거부된_파일의_재finalize는_409() {
        String session = login();
        byte[] notAnImage = "이미지 아님".getBytes(StandardCharsets.UTF_8);
        Res presign = presign(session, "image/png", notAnImage.length, sha256(notAnImage));
        upload(presign, notAnImage);
        String fileId = (String) presign.body().get("fileId");
        finalize(session, fileId);

        Res again = finalize(session, fileId);

        assertThat(again.status()).isEqualTo(409);
        assertThat(again.body().get("code")).isEqualTo("ALREADY_FINALIZED");
    }

    @Test
    @DisplayName("올리지도 않고 finalize 하면 거부한다")
    void 업로드_전_finalize() {
        String session = login();
        Res presign = presign(session, "image/png", 100, sha256("x".getBytes(StandardCharsets.UTF_8)));

        Res finalized = finalize(session, (String) presign.body().get("fileId"));

        assertThat(finalized.status()).isEqualTo(422);
        assertThat(finalized.body().get("code")).isEqualTo("INVALID_STATE_TRANSITION");
    }

    // --- 소유권 -------------------------------------------------------------

    @Test
    @DisplayName("남의 파일은 존재조차 알려 주지 않는다")
    void 다른_사용자_finalize는_404() throws Exception {
        String owner = login();
        String stranger = login();
        byte[] png = encode("png", 24, 24);
        Res presign = presign(owner, "image/png", png.length, sha256(png));
        upload(presign, png);
        String fileId = (String) presign.body().get("fileId");

        Res stolen = finalize(stranger, fileId);

        assertThat(stolen.status()).isEqualTo(404);
        assertThat(stolen.body().get("code")).isEqualTo("RESOURCE_NOT_FOUND");
        assertThat(scanStatusOf(fileId)).isEqualTo("PENDING");   // 남이 상태를 바꾸지 못한다
    }

    // --- 도우미 -------------------------------------------------------------

    /** 거부 사유는 공통 오류 봉투의 details 안에 들어온다. */
    @SuppressWarnings("unchecked")
    private static String rejectReason(Res response) {
        Map<String, Object> details = (Map<String, Object>) response.body().get("details");
        assertThat(details).as("거부 응답에는 details 가 있어야 한다").isNotNull();
        return String.valueOf(details.get("rejectReason"));
    }

    private String scanStatusOf(String fileId) {
        return jdbc.queryForObject("SELECT scan_status FROM uploaded_files WHERE id = ?::uuid",
                String.class, fileId);
    }

    private Res presign(String session, String mimeType, long sizeBytes, String checksum) {
        return send("POST", "/api/v1/uploads/presign",
                Map.of("mimeType", mimeType, "sizeBytes", sizeBytes, "checksum", checksum), session);
    }

    private Res finalize(String session, String fileId) {
        return send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);
    }

    /** presigned URL 로 바이트를 직접 올린다. API 서버를 거치지 않는 경로다. */
    @SuppressWarnings("unchecked")
    private int upload(Res presign, byte[] body) {
        URI url = URI.create((String) presign.body().get("uploadUrl"));
        Map<String, String> headers = (Map<String, String>) presign.body().get("requiredHeaders");
        HttpRequest.Builder request = HttpRequest.newBuilder(url)
                .method((String) presign.body().get("method"), HttpRequest.BodyPublishers.ofByteArray(body))
                .timeout(Duration.ofSeconds(30));
        headers.forEach((name, value) -> {
            // Content-Length 는 HttpClient 가 직접 정한다 (수동 지정 불가)
            if (!name.equalsIgnoreCase("content-length")) {
                request.header(name, value);
            }
        });
        try {
            return client.send(request.build(), HttpResponse.BodyHandlers.discarding()).statusCode();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** 새 사용자를 만들고 세션 쿠키를 돌려준다. */
    private String login() {
        String loginId = "up" + UUID.randomUUID().toString().substring(0, 8);
        String nickname = UUID.randomUUID().toString().substring(0, 8);
        String password = "uploaduploader1";
        send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", password, "nickname", nickname), null);
        Res login = send("POST", "/api/v1/auth/login",
                Map.of("loginId", loginId, "password", password), null);
        if (login.cookie() == null) {
            throw new IllegalStateException("로그인에 실패했습니다: " + login.body());
        }
        return login.cookie();
    }

    private record Res(int status, Map<String, Object> body, String cookie) {
    }

    private Res send(String method, String path, Object body, String cookie) {
        HttpRequest.BodyPublisher payload = body == null
                ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body));
        HttpRequest.Builder request = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .timeout(Duration.ofSeconds(30))
                .header("Content-Type", "application/json")
                .method(method, payload);
        if (cookie != null) {
            request.header("Cookie", cookie);
        }
        try {
            HttpResponse<String> response = client.send(request.build(), HttpResponse.BodyHandlers.ofString());
            Map<String, Object> parsed = response.body() == null || response.body().isBlank()
                    ? Map.of()
                    : JSON.readValue(response.body(), MAP);
            String session = response.headers().allValues("Set-Cookie").stream()
                    .filter(value -> value.startsWith("SEOULISLAND_SESSION="))
                    .map(value -> {
                        int end = value.indexOf(';');
                        return end < 0 ? value : value.substring(0, end);
                    })
                    .findFirst()
                    .orElse(null);
            return new Res(response.statusCode(), parsed, session);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] encode(String format, int width, int height) throws Exception {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        for (int x = 0; x < width; x++) {
            for (int y = 0; y < height; y++) {
                image.setRGB(x, y, (x * 7 + y * 13) & 0xFFFFFF);   // 압축 결과 길이를 크기별로 다르게
            }
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, format, out);
        return out.toByteArray();
    }

    private static byte[] pngHeader(int width, int height) {
        ByteBuffer buffer = ByteBuffer.allocate(24);
        buffer.put(new byte[] {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A});
        buffer.putInt(13);
        buffer.put("IHDR".getBytes(StandardCharsets.US_ASCII));
        buffer.putInt(width);
        buffer.putInt(height);
        return buffer.array();
    }

    private static String sha256(byte[] body) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(body));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
