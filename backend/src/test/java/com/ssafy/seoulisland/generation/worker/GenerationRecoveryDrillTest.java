package com.ssafy.seoulisland.generation.worker;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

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
 * 8번 5단계 — 복구 훈련: worker 강제 종료 · 서버 재시작 뒤 유실 0 · 중복 0.
 *
 * <ul>
 *   <li><b>worker 강제 종료</b>: 작업을 집은 worker 가 heartbeat 없이 사라짐 → lease 만료 →
 *       {@link GenerationJobRecovery} 가 다시 대기열로 → 새 worker 가 집어 끝냄. 죽은 줄 알았던 옛 worker 의 늦은 완료 보고는
 *       409 로 막혀 결과 · 비용이 두 번 생기지 않는다.</li>
 *   <li><b>서버 재시작</b>: 작업 상태 · lease 는 모두 DB 에 있다. 서버가 꺼졌다 켜져도 (메모리 상태 없음) 살아 있던 worker 는
 *       같은 token 으로 이어서 보고하고, 서버가 꺼진 사이 lease 가 끝난 작업은 켜진 뒤 첫 회수에서 다시 대기열로 간다.</li>
 *   <li>프로필마다 같은 경로: 차량과 물고기(운영자 미리 만들기) 모두. 사진 분석의 lease 만료 · 재시도는
 *       {@code VehicleImageJobApiTest} 가 같은 표(generation_jobs) 위에서 확인한다.</li>
 * </ul>
 *
 * <p>실제 프로세스를 죽이지는 않는다 — worker 가 사라진 효과(heartbeat 멈춤 → lease 만료)를 DB 시각으로 만든다.
 * 실제 GPU worker 강제 종료 측정은 GPU 부족(RTX 4050 6GB)으로 건너뛰었다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class GenerationRecoveryDrillTest {

    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    GenerationJobRecovery recovery;

    private ApiClient api() {
        return new ApiClient(port);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(api(), jdbc);
    }

    @Test
    @DisplayName("차량: worker 강제 종료 → 회수 → 새 worker 가 끝냄, 옛 worker 의 늦은 완료는 거절 (유실 0 · 중복 0)")
    void 차량_worker_강제_종료() {
        drainQueue();
        Who user = fx().member();
        String jobId = queueVehicle(user);
        drill(jobId, GlbFixtures.car(), Map.of("widthM", "1.8", "heightM", "1.45", "lengthM", "4.3"), false);
    }

    @Test
    @DisplayName("물고기(운영자): 같은 회수 경로로 유실 0 · 중복 0, 승인 대기 1건만 생긴다")
    void 물고기_worker_강제_종료() {
        drainQueue();
        Who admin = fx().admin();
        Res created = fx().call(admin, "POST", "/api/v1/admin/generation/fish-jobs", Map.of(
                "speciesCode", "MINNOW", "sourceFileId", upload(admin), "sourceKind", "HAND_DRAWN", "reason", "훈련"));
        assertThat(created.status()).isEqualTo(202);
        String jobId = (String) created.body().get("jobId");
        drill(jobId, GlbFixtures.car(0.0, 0.02, 0.07, 0.03), Map.of("widthM", "0.07", "heightM", "0.03", "lengthM", "0.02"), true);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM generated_content_assets WHERE generation_job_id = ?::uuid"
                + " AND status = 'PENDING_REVIEW'", Long.class, jobId)).isEqualTo(1L);
    }

    @Test
    @DisplayName("서버 재시작: 살아 있던 worker 는 같은 token 으로 이어서 끝내고, 꺼진 사이 lease 가 끝난 작업은 켜진 뒤 회수된다")
    void 서버_재시작() {
        drainQueue();
        String alive = queueVehicle(fx().member());
        Res claimedAlive = claim();
        assertThat(claimedAlive.body().get("jobId")).isEqualTo(alive);
        String aliveToken = (String) claimedAlive.body().get("leaseToken");
        String orphan = queueVehicle(fx().member());
        Res claimedOrphan = claim();
        assertThat(claimedOrphan.body().get("jobId")).isEqualTo(orphan);

        // --- 서버가 꺼졌다 켜졌다: 메모리에 든 것은 없고, 꺼진 사이 orphan 의 worker 는 사라져 lease 가 끝났다 ---
        jdbc.update("UPDATE generation_jobs SET lease_expires_at = now() - interval '1 minute' WHERE id = ?::uuid", orphan);
        int reclaimed = recovery.reclaim();

        assertThat(reclaimed).isGreaterThanOrEqualTo(1);
        assertThat(statusOf(orphan)).isEqualTo("QUEUED");
        assertThat(statusOf(alive)).as("살아 있는 lease 는 건드리지 않는다").isEqualTo("PREPROCESSING");
        Res beat = heartbeat(alive, aliveToken, "GENERATING");
        assertThat(beat.status()).as(String.valueOf(beat.body())).isEqualTo(200);
        byte[] glb = GlbFixtures.car();
        upload(ticket(claimedAlive, "model"), glb);
        upload(ticket(claimedAlive, "thumbnail"), png());
        Res done = complete(claimedAlive, glb.length, Map.of("widthM", "1.8", "heightM", "1.45", "lengthM", "4.3"));
        assertThat(done.body().get("status")).isEqualTo("SUCCEEDED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM generation_artifacts WHERE generation_job_id = ?::uuid",
                Long.class, alive)).isEqualTo(1L);
        drainQueue();
    }

    /** 집기 → heartbeat → 강제 종료(lease 만료) → 회수 → 다시 집기 → 완료 · 옛 보고 거절 → 결과 1개 확인 */
    private void drill(String jobId, byte[] glb, Map<String, Object> dims, boolean withLod) {
        Res first = claim();
        assertThat(first.body().get("jobId")).isEqualTo(jobId);
        String oldToken = (String) first.body().get("leaseToken");
        assertThat(heartbeat(jobId, oldToken, "GENERATING").status()).isEqualTo(200);
        // 옛 worker 가 결과를 올려 둔 채 죽었다 (완료 보고 전)
        upload(ticket(first, "model"), glb);

        // --- worker 강제 종료: heartbeat 가 멈추고 lease 가 끝났다 ---
        jdbc.update("UPDATE generation_jobs SET lease_expires_at = now() - interval '1 second' WHERE id = ?::uuid", jobId);
        assertThat(recovery.reclaim()).isGreaterThanOrEqualTo(1);
        assertThat(statusOf(jobId)).isEqualTo("QUEUED");
        assertThat(jdbc.queryForObject("SELECT attempt_count FROM generation_jobs WHERE id = ?::uuid", Integer.class, jobId))
                .isEqualTo(1);
        jdbc.update("UPDATE generation_jobs SET next_attempt_at = now() - interval '1 second' WHERE id = ?::uuid", jobId);

        // 새 worker (같은 자격 · 새 lease)
        Res second = claim();
        assertThat(second.body().get("jobId")).isEqualTo(jobId);
        String newToken = (String) second.body().get("leaseToken");
        assertThat(newToken).isNotEqualTo(oldToken);
        upload(ticket(second, "model"), glb);
        upload(ticket(second, "thumbnail"), png());
        if (withLod) {
            upload(ticket(second, "lod"), glb);
        }

        // 죽은 줄 알았던 옛 worker 가 늦게 완료를 보고 → 거절
        Res late = complete(first, glb.length, dims);
        assertThat(late.status()).isEqualTo(409);
        assertThat(late.code()).isEqualTo("LEASE_INVALID");

        Res done = withLod ? completeWithLod(second, glb.length, dims) : complete(second, glb.length, dims);
        assertThat(done.status()).as(String.valueOf(done.body())).isEqualTo(200);
        assertThat(done.body().get("status")).isEqualTo("SUCCEEDED");

        // 유실 0 · 중복 0: 끝난 작업 1개 · 결과 1개 · 비용은 묶인 것 하나만 확정
        assertThat(statusOf(jobId)).isEqualTo("SUCCEEDED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM generation_artifacts WHERE generation_job_id = ?::uuid",
                Long.class, jobId)).isEqualTo(1L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM generation_charges WHERE generation_job_id = ?::uuid"
                + " AND status = 'HELD'", Long.class, jobId)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM generation_charges WHERE generation_job_id = ?::uuid"
                + " AND status = 'CAPTURED'", Long.class, jobId)).isLessThanOrEqualTo(1L);
        assertThat(complete(second, glb.length, dims).status()).as("같은 완료를 두 번 보내도").isEqualTo(409);
    }

    // --- 도우미 -------------------------------------------------------------

    private Res claim() {
        return api().sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), headers(null));
    }

    private Res heartbeat(String jobId, String token, String status) {
        return api().sendWithHeaders("POST", "/internal/v1/generation-jobs/" + jobId + "/heartbeat",
                Map.of("status", status, "progressPercent", 40), headers(token));
    }

    private Res complete(Res claimed, long size, Map<String, Object> dims) {
        return api().sendWithHeaders("POST", "/internal/v1/generation-jobs/" + claimed.body().get("jobId") + "/complete",
                completeBody(claimed, size, dims, false), headers((String) claimed.body().get("leaseToken")));
    }

    private Res completeWithLod(Res claimed, long size, Map<String, Object> dims) {
        return api().sendWithHeaders("POST", "/internal/v1/generation-jobs/" + claimed.body().get("jobId") + "/complete",
                completeBody(claimed, size, dims, true), headers((String) claimed.body().get("leaseToken")));
    }

    private static Map<String, Object> completeBody(Res claimed, long size, Map<String, Object> dims, boolean withLod) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("modelFileId", ticket(claimed, "model").get("fileId"));
        Map<String, Object> thumbnail = ticket(claimed, "thumbnail");
        body.put("thumbnailFileId", thumbnail == null ? null : thumbnail.get("fileId"));
        body.put("polygonCount", 100);
        body.put("fileSizeBytes", size);
        body.putAll(dims);
        body.put("metadata", Map.of("drill", true));
        if (withLod) {
            body.put("lodFileId", ticket(claimed, "lod").get("fileId"));
            body.put("lodPolygonCount", 50);
            body.put("lodFileSizeBytes", size);
        }
        return body;
    }

    private static Map<String, String> headers(String leaseToken) {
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

    private String statusOf(String jobId) {
        return jdbc.queryForObject("SELECT status FROM generation_jobs WHERE id = ?::uuid", String.class, jobId);
    }

    private void drainQueue() {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status = 'CANCELLED', finished_at = COALESCE(finished_at, now()),
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                   AND job_type <> 'PHOTO_STYLE_ANALYSIS'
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
