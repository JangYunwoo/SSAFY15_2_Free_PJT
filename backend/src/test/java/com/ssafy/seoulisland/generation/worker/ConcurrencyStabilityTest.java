package com.ssafy.seoulisland.generation.worker;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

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
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.generation.validation.GlbFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 동시 접속 안정화 (9/12) — 같은 작업을 여러 주체가 동시에 건드릴 때.
 *
 * <p>여기서 지켜야 할 것은 "작업 하나는 한 번만 처리된다"이다. worker 여러 대의 claim,
 * worker 의 완료 보고와 회수 스케줄러, 사용자 취소와 worker claim, 같은 사용자의 중복 생성
 * 요청이 서로 덮어쓰지 않는지 확인한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class ConcurrencyStabilityTest {

    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private TransactionTemplate tx;

    @Autowired
    private GenerationJobRecovery recovery;

    private ApiClient api;

    @BeforeEach
    void setUp() {
        api = new ApiClient(port);
        drainQueue();
    }

    // --- worker 선점 --------------------------------------------------------

    @Test
    @DisplayName("worker 여러 대가 동시에 claim 해도 작업마다 한 번만 나간다")
    void 동시_claim_은_작업마다_한_번() throws Exception {
        Set<String> queued = new HashSet<>();
        for (int i = 0; i < 6; i++) {
            queued.add(queueJob(newPlayer()));
        }

        List<String> claimed = race(() -> {
            Res res = api.sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), workerHeaders(null));
            return res.status() == 200 ? (String) res.body().get("jobId") : null;
        }, 12).stream().filter(java.util.Objects::nonNull).toList();

        assertThat(claimed).as("같은 작업을 두 worker 가 받으면 GPU 를 두 번 쓰고 결과가 덮어써진다")
                .doesNotHaveDuplicates()
                .containsExactlyInAnyOrderElementsOf(queued);
    }

    @Test
    @DisplayName("worker 가 보고 중인(잠근) 작업은 회수 스케줄러가 건너뛰고, 놓은 뒤에 회수한다")
    void 보고_중인_작업은_회수가_건너뛴다() throws Exception {
        String jobId = queueJob(newPlayer());
        claim();
        jdbc.update("UPDATE generation_jobs SET lease_expires_at = now() - interval '1 minute' WHERE id = ?::uuid", jobId);

        CountDownLatch locked = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newSingleThreadExecutor()) {
            // 완료 보고 트랜잭션이 행을 잡고 있는 상황을 재현한다
            Future<?> holder = pool.submit(() -> tx.executeWithoutResult(status -> {
                jdbc.queryForList("SELECT id FROM generation_jobs WHERE id = ?::uuid FOR UPDATE", jobId);
                locked.countDown();
                await(release);
            }));
            assertThat(locked.await(5, TimeUnit.SECONDS)).isTrue();

            int whileLocked = recovery.reclaim();
            assertThat(whileLocked).as("잠긴 행을 기다리거나 덮어쓰지 않고 건너뛴다").isZero();
            assertThat(status(jobId)).isEqualTo("PREPROCESSING");

            release.countDown();
            holder.get(5, TimeUnit.SECONDS);
        }

        assertThat(recovery.reclaim()).isEqualTo(1);
        assertThat(status(jobId)).isEqualTo("QUEUED");
    }

    @Test
    @DisplayName("같은 결과를 동시에 두 번 완료 보고하면 한 번만 반영된다")
    void 동시_완료_보고는_한_번만() throws Exception {
        String jobId = queueJob(newPlayer());
        Res claimed = claim();
        Map<String, Object> body = uploadResults(claimed);
        String token = (String) claimed.body().get("leaseToken");

        List<Integer> statuses = race(() -> api.sendWithHeaders("POST",
                "/internal/v1/generation-jobs/" + jobId + "/complete", body, workerHeaders(token)).status(), 2);

        assertThat(statuses).containsExactlyInAnyOrder(200, 409);
        assertThat(status(jobId)).isEqualTo("SUCCEEDED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM generation_artifacts WHERE generation_job_id = ?::uuid",
                Integer.class, jobId)).isEqualTo(1);
    }

    @Test
    @DisplayName("사용자 취소와 worker claim 이 겹쳐도 한쪽 결과가 사라지지 않는다")
    void 취소와_claim_이_겹쳐도_일관된다() throws Exception {
        for (int round = 0; round < 10; round++) {
            drainQueue();
            Player owner = newPlayer();
            String jobId = queueJob(owner);

            List<Integer> results = race2(
                    () -> api.send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, owner.session()).status(),
                    () -> api.sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(),
                            workerHeaders(null)).status());
            int claimStatus = results.get(1);

            Map<String, Object> row = jdbc.queryForMap(
                    "SELECT status, leased_by, cancel_requested_at FROM generation_jobs WHERE id = ?::uuid", jobId);
            if (claimStatus == 200) {
                // worker 가 먼저 가져갔다 -> 취소는 "요청"으로 남고 임대는 살아 있어야 한다
                assertThat(row.get("status")).as("round %d", round).isNotEqualTo("CANCELLED");
                assertThat(row.get("leased_by")).as("round %d", round).isNotNull();
                assertThat(row.get("cancel_requested_at")).as("round %d", round).isNotNull();
            } else {
                // 취소가 먼저 -> worker 는 이 작업을 받지 못한다
                assertThat(row.get("status")).as("round %d", round).isEqualTo("CANCELLED");
                assertThat(row.get("leased_by")).as("round %d", round).isNull();
            }
        }
    }

    // --- 중복 생성 요청 -----------------------------------------------------

    @Test
    @DisplayName("같은 사용자가 생성 요청을 동시에 여러 번 보내도 하나만 접수된다")
    void 중복_생성_요청은_하나만() throws Exception {
        Player player = newPlayer();
        String fileId = uploadImage(player);
        Map<String, Object> body = Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT")));

        List<Integer> statuses = race(() -> com.ssafy.seoulisland.support.GenerationFixtures.submit(api, body, player.session()).status(), 5);

        assertThat(statuses).filteredOn(s -> s == 202).hasSize(1);
        assertThat(statuses).filteredOn(s -> s != 202).allMatch(s -> s == 429);
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM generation_jobs
                 WHERE requester_player_id = ?::uuid AND status = 'QUEUED'
                """, Integer.class, player.id())).isEqualTo(1);
    }

    // --- 도우미 -------------------------------------------------------------

    record Player(String session, String id) {
    }

    private Player newPlayer() {
        String session = api.newSession();
        Res me = api.send("GET", "/api/v1/me", null, session);
        return new Player(session, (String) me.child("player").get("id"));
    }

    private Res claim() {
        Res res = api.sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), workerHeaders(null));
        assertThat(res.status()).isEqualTo(200);
        return res;
    }

    private String status(String jobId) {
        return jdbc.queryForObject("SELECT status FROM generation_jobs WHERE id = ?::uuid", String.class, jobId);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> uploadResults(Res claimed) {
        Map<String, Object> model = (Map<String, Object>) claimed.child("upload").get("model");
        Map<String, Object> thumbnail = (Map<String, Object>) claimed.child("upload").get("thumbnail");
        byte[] glb = GlbFixtures.car();
        api.uploadTo((String) model.get("url"), (String) model.get("method"),
                (Map<String, String>) model.get("requiredHeaders"), glb);
        api.uploadTo((String) thumbnail.get("url"), (String) thumbnail.get("method"),
                (Map<String, String>) thumbnail.get("requiredHeaders"), png());
        return Map.of(
                "modelFileId", model.get("fileId"),
                "thumbnailFileId", thumbnail.get("fileId"),
                "polygonCount", 1000, "fileSizeBytes", glb.length,
                "widthM", "1.80", "heightM", "1.45", "lengthM", "4.30",
                "metadata", Map.of("seed", 1));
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
    private String uploadImage(Player player) {
        byte[] png = png();
        Res presign = api.send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), player.session());
        api.uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api.send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, player.session());
        return fileId;
    }

    private String queueJob(Player player) {
        String fileId = uploadImage(player);
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api, Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), player.session());
        if (created.status() != 202) {
            throw new IllegalStateException("작업 생성 실패: " + created.body());
        }
        return (String) created.body().get("jobId");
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

    private static <T> List<T> race(Callable<T> call, int threads) throws Exception {
        return collect(Collections.nCopies(threads, call));
    }

    private static <T> List<T> race2(Callable<T> first, Callable<T> second) throws Exception {
        return collect(List.of(first, second));
    }

    /** 모든 호출을 같은 순간에 출발시킨다 (스레드가 준비되는 시차로 경쟁이 사라지지 않게). */
    private static <T> List<T> collect(List<Callable<T>> calls) throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(calls.size())) {
            List<Future<T>> futures = new ArrayList<>();
            for (Callable<T> call : calls) {
                futures.add(pool.submit(() -> {
                    start.await();
                    return call.call();
                }));
            }
            start.countDown();
            List<T> results = new ArrayList<>();
            for (Future<T> future : futures) {
                results.add(future.get(30, TimeUnit.SECONDS));
            }
            return results;
        }
    }

    private static void await(CountDownLatch latch) {
        try {
            latch.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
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
