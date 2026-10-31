package com.ssafy.seoulisland.support;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import javax.imageio.ImageIO;

import org.springframework.jdbc.core.JdbcTemplate;

import com.ssafy.seoulisland.support.ApiClient.Res;

/**
 * 차량 꾸미기 테스트 도우미. 실제 API 경로(업로드 presign → PUT → finalize, 기준 차량 받기)를 그대로 지난다.
 */
public final class CustomizationFixtures {

    public static final String WORKER_ID = "test-worker";
    public static final String WORKER_SECRET = "test-worker-secret";

    private final ApiClient api;
    private final JdbcTemplate jdbc;

    public CustomizationFixtures(ApiClient api, JdbcTemplate jdbc) {
        this.api = api;
        this.jdbc = jdbc;
    }

    public record Player(String session, String id) {
    }

    public Player newPlayer() {
        String session = api.newSession();
        String id = (String) api.send("GET", "/api/v1/me", null, session).child("player").get("id");
        return new Player(session, id);
    }

    public static String key() {
        return UUID.randomUUID().toString();
    }

    /** 세션 + 선택 Idempotency-Key 로 보낸다. */
    public Res call(Player player, String method, String path, Object body, String idempotencyKey) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Cookie", player.session());
        if (idempotencyKey != null) {
            headers.put("Idempotency-Key", idempotencyKey);
        }
        return api.sendWithHeaders(method, path, body, headers);
    }

    public Res get(Player player, String path) {
        return api.send("GET", path, null, player.session());
    }

    /** 기준 차량을 받고 vehicleAssetId 를 돌려준다. */
    public String baseVehicle(Player player) {
        Res res = call(player, "POST", "/api/v1/me/base-vehicle", null, key());
        if (res.status() != 201 && res.status() != 200) {
            throw new IllegalStateException("기준 차량 받기 실패: " + res.body());
        }
        return (String) res.body().get("vehicleAssetId");
    }

    /** presign → PUT → finalize. CLEAN 이 된 fileId. */
    @SuppressWarnings("unchecked")
    public String upload(Player player, byte[] body, String mimeType) {
        Res presign = api.send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", mimeType, "sizeBytes", body.length, "checksum", ApiClient.sha256(body)), player.session());
        if (presign.status() != 201 && presign.status() != 200) {
            throw new IllegalStateException("presign 실패: " + presign.body());
        }
        api.uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), body);
        String fileId = (String) presign.body().get("fileId");
        Res finalized = api.send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, player.session());
        if (!"CLEAN".equals(finalized.body().get("scanStatus"))) {
            throw new IllegalStateException("finalize 실패: " + finalized.body());
        }
        return fileId;
    }

    /** 업로드 + derivative. derivative 응답. */
    public Res decal(Player player, byte[] body, String mimeType) {
        String source = upload(player, body, mimeType);
        return call(player, "POST", "/api/v1/customization-decals", Map.of("fileId", source), null);
    }

    /** schema-cases 의 첫 케이스 모양(stripe-01 하나)을 이 차로 맞춘 Customization v1. */
    public static Map<String, Object> data(String vehicleAssetId) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("version", 1);
        data.put("vehicleAssetId", vehicleAssetId);
        data.put("templateCode", "seoul-car");
        data.put("templateVersion", 1);
        data.put("bodyColor", "#C61E32");
        data.put("secondaryColor", "#111111");
        data.put("finish", "glossy");
        List<Object> decals = new ArrayList<>();
        decals.add(stockDecal("stripe-01"));
        data.put("decals", decals);
        data.put("source", "manual");
        return data;
    }

    public static Map<String, Object> stockDecal(String stockId) {
        return decal(Map.of("kind", "stock", "stockId", stockId));
    }

    public static Map<String, Object> uploadDecal(String fileId) {
        return decal(Map.of("kind", "upload", "fileId", fileId));
    }

    private static Map<String, Object> decal(Map<String, Object> ref) {
        Map<String, Object> decal = new LinkedHashMap<>();
        decal.put("ref", ref);
        decal.put("side", "left");
        decal.put("x", 0.45);
        decal.put("y", 0.52);
        decal.put("scale", 0.3);
        decal.put("rotation", 15);
        decal.put("flipX", false);
        decal.put("opacity", 1.0);
        return decal;
    }

    // --- 이미지 ---------------------------------------------------------------

    public static byte[] png(int width, int height, boolean alpha) {
        BufferedImage image = new BufferedImage(width, height,
                alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        for (int x = 0; x < width; x++) {
            for (int y = 0; y < height; y++) {
                int a = alpha ? ((x + y) % 2 == 0 ? 0xFF : 0x80) : 0xFF;
                image.setRGB(x, y, (a << 24) | ((x * 7) & 0xFF) << 16 | ((y * 5) & 0xFF) << 8 | 0x40);
            }
        }
        return encode(image, "png");
    }

    public static byte[] jpeg(int width, int height) {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        for (int x = 0; x < width; x++) {
            for (int y = 0; y < height; y++) {
                image.setRGB(x, y, ((x * 3) & 0xFF) << 16 | ((y * 3) & 0xFF) << 8 | 0x80);
            }
        }
        return encode(image, "jpg");
    }

    public static byte[] encode(BufferedImage image, String format) {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(image, format, out);
            return out.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** shared 계약 자산 (classpath 의 vehicle-customization/...) */
    public static byte[] shared(String path) {
        try (InputStream in = CustomizationFixtures.class.getClassLoader()
                .getResourceAsStream("vehicle-customization/" + path)) {
            if (in == null) {
                throw new IllegalStateException("없는 shared 자산: " + path);
            }
            return in.readAllBytes();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    // --- worker ---------------------------------------------------------------

    public static Map<String, String> workerHeaders(String leaseToken) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("X-Worker-Id", WORKER_ID);
        headers.put("X-Worker-Secret", WORKER_SECRET);
        if (leaseToken != null) {
            headers.put("X-Lease-Token", leaseToken);
        }
        return headers;
    }

    public Res worker(String path, Object body, String leaseToken) {
        return api.sendWithHeaders("POST", "/internal/v1/vehicle-image-jobs" + path, body, workerHeaders(leaseToken));
    }

    /** claim 은 전체에서 가장 오래된 QUEUED 를 집으므로 앞선 테스트가 남긴 분석 작업을 치운다. */
    public void drainImageJobs() {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status = 'CANCELLED', finished_at = COALESCE(finished_at, now()),
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL
                 WHERE job_type = 'PHOTO_STYLE_ANALYSIS'
                   AND status IN ('QUEUED', 'PREPROCESSING', 'GENERATING', 'STYLING', 'OPTIMIZING', 'VALIDATING')
                """);
    }
}
