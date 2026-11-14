package com.ssafy.seoulisland.support;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import javax.imageio.ImageIO;

import org.springframework.jdbc.core.JdbcTemplate;

import com.ssafy.seoulisland.generation.validation.GlbFixtures;
import com.ssafy.seoulisland.support.ApiClient.Res;

/**
 * 생성 작업을 실제 API 경로(업로드 → 접수 → worker claim·complete)로 원하는 상태까지 만든다.
 *
 * <p>상태 자체는 DB 로 바꿀 수 있지만, 성공 결과는 artifact·파일 행이 함께 있어야 하므로
 * worker 내부 API 를 그대로 지난다.
 */
public final class GenerationFixtures {

    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";

    private final ApiClient api;
    private final JdbcTemplate jdbc;

    public GenerationFixtures(ApiClient api, JdbcTemplate jdbc) {
        this.api = api;
        this.jdbc = jdbc;
    }

    /** Explicit initialized-worker fixture through the authenticated protocol.
     * Never used by readiness/absence tests, which use plain ApiClient requests. */
    public static Map<String,Object> workerReadyBody() {
        return Map.of("protocolVersion",3,"workerVersion","fixture-protocol-v3","provider","hunyuan",
            "readyModes",List.of("LEGACY","GAME_DESIGN","REALISTIC_PHOTO"));
    }
    public static void ready(ApiClient api) {
        Res response=api.sendWithHeaders("POST","/internal/v1/generation-jobs/readiness",workerReadyBody(),workerHeaders(null));
        if(response.status()!=204) throw new IllegalStateException("worker readiness fixture failed: "+response.status());
    }
    public static Res submit(ApiClient api,Object body,String session) {
        ready(api);return api.send("POST","/api/v1/generation-jobs",body,session);
    }
    public static Res submitHeaders(ApiClient api,Object body,Map<String,String> headers) {
        ready(api);return api.sendWithHeaders("POST","/api/v1/generation-jobs",body,headers);
    }

    /** 업로드를 마치고 QUEUED 작업을 만든다. */
    @SuppressWarnings("unchecked")
    public String queueJob(String session) {
        byte[] png = png();
        Res presign = api.send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), session);
        api.uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api.send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);

        Res created = submit(api,
                Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), session);
        if (created.status() != 202) {
            throw new IllegalStateException("작업 생성 실패: " + created.body());
        }
        return (String) created.body().get("jobId");
    }

    /** worker 가 검사를 통과하는 GLB 를 올리고 완료해 SUCCEEDED 가 된 작업. */
    @SuppressWarnings("unchecked")
    public String succeededJob(String session) {
        drainQueue();
        String jobId = queueJob(session);
        Res claimed = api.sendWithHeaders("POST", "/internal/v1/generation-jobs/claim",
                workerReadyBody(), workerHeaders(null));
        Map<String, Object> model = (Map<String, Object>) claimed.child("upload").get("model");
        Map<String, Object> thumbnail = (Map<String, Object>) claimed.child("upload").get("thumbnail");

        byte[] glb = GlbFixtures.car();
        api.uploadTo((String) model.get("url"), (String) model.get("method"),
                (Map<String, String>) model.get("requiredHeaders"), glb);
        api.uploadTo((String) thumbnail.get("url"), (String) thumbnail.get("method"),
                (Map<String, String>) thumbnail.get("requiredHeaders"), png());

        Res completed = api.sendWithHeaders("POST", "/internal/v1/generation-jobs/" + jobId + "/complete", Map.of(
                "modelFileId", model.get("fileId"),
                "thumbnailFileId", thumbnail.get("fileId"),
                "polygonCount", 1000, "fileSizeBytes", glb.length,
                "widthM", "1.80", "heightM", "1.45", "lengthM", "4.30",
                "metadata", Map.of("seed", 1234)),
                workerHeaders((String) claimed.body().get("leaseToken")));
        if (completed.status() != 200) {
            throw new IllegalStateException("worker 완료 실패: " + completed.body());
        }
        return jobId;
    }

    /** worker 가 시스템 오류로 끝낸 것처럼 FAILED 로 만든다. */
    public void markFailed(String jobId) {
        markTerminal(jobId, "FAILED");
        jdbc.update("UPDATE generation_jobs SET error_code = 'WORKER_CRASHED', error_message = '생성 서버가 멈췄습니다.'"
                + " WHERE id = ?::uuid", jobId);
    }

    public void markTerminal(String jobId, String status) {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status = ?, finished_at = now(),
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL
                 WHERE id = ?::uuid
                """, status, jobId);
    }

    /** claim 은 전체에서 가장 오래된 QUEUED 를 집으므로 앞선 테스트가 남긴 작업을 치운다. */
    public void drainQueue() {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status='CANCELLED', finished_at=COALESCE(finished_at, now()),
                       leased_by=NULL, lease_token_hash=NULL, lease_expires_at=NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);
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
