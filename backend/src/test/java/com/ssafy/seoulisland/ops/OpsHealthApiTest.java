package com.ssafy.seoulisland.ops;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.availability.ApplicationAvailability;
import org.springframework.boot.availability.AvailabilityChangeEvent;
import org.springframework.boot.availability.ReadinessState;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.ops.GenerationQueueInspector.QueueSnapshot;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

import io.micrometer.core.instrument.MeterRegistry;

/**
 * 베타 운영 상태 점검 (8/12) — 의존성이 모두 정상일 때.
 *
 * <p>DB·스토리지가 죽었을 때는 {@link DependencyOutageHealthTest} 가 본다.
 *
 * <p>테스트 컨테이너를 다른 테스트와 함께 쓰므로 남의 작업·worker 기록이 섞여 있을 수 있다.
 * worker 판정은 기록을 비우고 시작하고, 대기열 판정은 "내가 만든 작업 id 가 잡히는가"로 본다.
 * 시각을 조작한 작업은 끝에 반드시 종료 상태로 돌려 다른 테스트의 claim 순서를 흐트리지 않는다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
@ExtendWith(OutputCaptureExtension.class)
class OpsHealthApiTest {

    private static final String PASSWORD = "testpassword1";
    private static final Map<String, String> WORKER = Map.of(
            "X-Worker-Id", "test-worker", "X-Worker-Secret", "test-worker-secret");

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private OpsMonitor monitor;

    @Autowired
    private GracefulShutdownReporter shutdown;

    @Autowired
    private ApplicationAvailability availability;

    @Autowired
    private ConfigurableApplicationContext context;

    @Autowired
    private Environment environment;

    @Autowired
    private MeterRegistry meters;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    @BeforeEach
    void 워커_기록_비우기() {
        jdbc.update("DELETE FROM worker_heartbeats");
    }

    // --- liveness / readiness ---------------------------------------------

    @Test
    @DisplayName("정상: liveness·readiness 모두 UP, 익명에게는 상태만 보인다")
    void 정상_상태() {
        Res liveness = api().send("GET", "/actuator/health/liveness", null, null);
        Res readiness = api().send("GET", "/actuator/health/readiness", null, null);

        assertThat(liveness.status()).isEqualTo(200);
        assertThat(liveness.body()).containsEntry("status", "UP");
        assertThat(readiness.status()).isEqualTo(200);
        assertThat(readiness.body()).containsEntry("status", "UP");
        assertThat(readiness.body()).as("상세는 관리자만").doesNotContainKey("components");
    }

    @Test
    @DisplayName("readiness 는 DB 와 오브젝트 스토리지를 본다 (관리자 상세)")
    void readiness_구성() {
        Res readiness = api().send("GET", "/actuator/health/readiness", null, adminSession());

        Map<String, Object> components = readiness.child("components");
        assertThat(components).containsKeys("db", "objectStorage", "readinessState");
        assertThat(components).as("worker 장애로 백엔드를 트래픽에서 빼지 않는다")
                .doesNotContainKeys("aiWorker", "generationQueue");
        assertThat(status(components, "objectStorage")).isEqualTo("UP");
        assertThat(status(components, "db")).isEqualTo("UP");
    }

    @Test
    @DisplayName("일반 사용자는 health 상세를 볼 수 없다")
    void 일반_사용자는_상세_없음() {
        Res generation = api().send("GET", "/actuator/health/generation", null, api().newSession());

        assertThat(generation.status()).isEqualTo(200);
        assertThat(generation.body()).doesNotContainKey("components");
    }

    // --- worker heartbeat ------------------------------------------------

    @Test
    @DisplayName("worker 를 본 적이 없으면 생성 파이프라인은 DEGRADED(200) 이고 readiness 는 그대로 UP")
    void 워커_없음() {
        Res generation = api().send("GET", "/actuator/health/generation", null, adminSession());

        assertThat(generation.status()).as("DEGRADED 는 200 으로 응답한다").isEqualTo(200);
        assertThat(generation.body()).containsEntry("status", "DEGRADED");
        Map<String, Object> worker = component(generation, "aiWorker");
        assertThat(worker).containsEntry("status", "DEGRADED");
        assertThat(details(worker)).containsEntry("reason", "NO_WORKER_SEEN");
        assertThat(api().send("GET", "/actuator/health/readiness", null, null).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("worker 호출은 생존 신호로 저장되고, 마지막 활동이 오래되면 만료로 본다")
    void 워커_heartbeat_저장과_만료() {
        // 존재하지 않는 작업이라 보고는 거절되지만, worker 가 살아서 요청했다는 사실은 남는다.
        Res rejected = api().sendWithHeaders("POST",
                "/internal/v1/generation-jobs/" + UUID.randomUUID() + "/heartbeat",
                Map.of("status", "GENERATING", "progressPercent", 40),
                withLease("not-a-real-lease"));
        assertThat(rejected.status()).isGreaterThanOrEqualTo(400);

        Map<String, Object> row = jdbc.queryForMap(
                "SELECT last_action, last_seen_at > now() - interval '1 minute' AS recent "
                        + "FROM worker_heartbeats WHERE worker_id = 'test-worker'");
        assertThat(row).containsEntry("last_action", "HEARTBEAT").containsEntry("recent", true);

        String admin = adminSession();
        Map<String, Object> alive = component(api().send("GET", "/actuator/health/generation", null, admin), "aiWorker");
        assertThat(alive).containsEntry("status", "UP");
        assertThat(details(alive)).containsEntry("aliveWorkers", 1);

        // 기준(기본 2분)보다 오래 조용했던 것으로 만든다
        jdbc.update("UPDATE worker_heartbeats SET last_seen_at = now() - interval '10 minutes'");
        Map<String, Object> expired = component(api().send("GET", "/actuator/health/generation", null, admin), "aiWorker");
        assertThat(expired).containsEntry("status", "DEGRADED");
        assertThat(details(expired)).containsEntry("reason", "WORKER_HEARTBEAT_EXPIRED")
                .containsEntry("aliveWorkers", 0);
    }

    @Test
    @DisplayName("worker 생존 기록에는 비밀이 남지 않는다")
    void 워커_기록에_비밀_없음() {
        api().sendWithHeaders("POST", "/internal/v1/generation-jobs/" + UUID.randomUUID() + "/heartbeat",
                Map.of("status", "GENERATING", "progressPercent", 40), withLease("lease-token-value"));

        String dump = jdbc.queryForList("SELECT * FROM worker_heartbeats").toString();
        assertThat(dump).doesNotContain("test-worker-secret", "lease-token-value");
    }

    // --- 오래된 작업 ----------------------------------------------------------

    @Test
    @DisplayName("오래 기다린 대기 작업과 heartbeat 가 끊긴 실행 작업을 찾아 알린다")
    void 오래된_작업_탐지(CapturedOutput output) {
        String jobId = queueJob(api().newSession());
        try {
            assertThat(monitor.check().staleQueuedJobIds()).as("방금 만든 작업은 밀린 것이 아니다")
                    .doesNotContain(UUID.fromString(jobId));

            jdbc.update("UPDATE generation_jobs SET created_at = now() - interval '1 hour' WHERE id = ?::uuid", jobId);
            QueueSnapshot queued = monitor.check();
            assertThat(queued.staleQueuedJobIds()).contains(UUID.fromString(jobId));
            assertThat(output).contains("event=ops_stale_jobs").contains(jobId);

            // 실행 중으로 바꾸고 마지막 heartbeat 를 오래전으로. 임대는 아직 유효해서 회수 대상이 아니다.
            jdbc.update("""
                    UPDATE generation_jobs
                       SET status = 'GENERATING', started_at = now() - interval '1 hour',
                           heartbeat_at = now() - interval '1 hour', leased_by = 'ghost-worker',
                           lease_token_hash = repeat('a', 64), lease_expires_at = now() + interval '1 hour'
                     WHERE id = ?::uuid
                    """, jobId);
            QueueSnapshot running = monitor.check();
            assertThat(running.stuckRunningJobIds()).contains(UUID.fromString(jobId));
            assertThat(running.staleQueuedJobIds()).doesNotContain(UUID.fromString(jobId));

            Map<String, Object> queue = component(
                    api().send("GET", "/actuator/health/generation", null, adminSession()), "generationQueue");
            assertThat(queue).containsEntry("status", "DEGRADED");
            assertThat(details(queue).get("stuckRunningJobIds").toString()).contains(jobId);
        } finally {
            finish(jobId);
        }
    }

    @Test
    @DisplayName("임대가 만료됐는데도 회수되지 않고 남은 작업도 멈춘 작업으로 본다")
    void 회수_안_된_임대_탐지() {
        String jobId = queueJob(api().newSession());
        try {
            jdbc.update("""
                    UPDATE generation_jobs
                       SET status = 'GENERATING', started_at = now(), heartbeat_at = now(),
                           leased_by = 'ghost-worker', lease_token_hash = repeat('b', 64),
                           lease_expires_at = now() - interval '10 minutes'
                     WHERE id = ?::uuid
                    """, jobId);
            assertThat(monitor.check().stuckRunningJobIds()).contains(UUID.fromString(jobId));
        } finally {
            finish(jobId);
        }
    }

    // --- 운영자 상태 API --------------------------------------------------

    @Test
    @DisplayName("운영자 상태 API 는 worker·대기열·생성 성공률(기존 메트릭 재사용)을 한 번에 준다")
    void 운영자_상태() {
        api().sendWithHeaders("POST", "/internal/v1/generation-jobs/" + UUID.randomUUID() + "/heartbeat",
                Map.of("status", "GENERATING", "progressPercent", 40), withLease("x"));
        meters.counter(GenerationStats.TRANSITION, "status", "SUCCEEDED", "reason", "none").increment(3);
        meters.counter(GenerationStats.TRANSITION, "status", "FAILED", "reason", "OPS_TEST").increment();

        Res status = api().send("GET", "/api/v1/admin/ops/status", null, adminSession());

        assertThat(status.status()).isEqualTo(200);
        assertThat(status.body()).containsKeys("checkedAt", "aliveWorkers", "workers", "queue", "generationSinceStart");
        assertThat(status.body()).containsEntry("aliveWorkers", 1);
        assertThat(status.child("queue")).containsKeys("queued", "running", "staleQueued", "stuckRunning");
        Map<String, Object> generation = status.child("generationSinceStart");
        assertThat(generation).containsKeys("succeeded", "failed", "timedOut", "successRate", "failureRate",
                "successMeanMs");
        assertThat(((Number) generation.get("succeeded")).longValue()).isGreaterThanOrEqualTo(3);
        assertThat(((Number) generation.get("failed")).longValue()).isGreaterThanOrEqualTo(1);
        assertThat(generation.get("successRate")).isNotNull();
    }

    @Test
    @DisplayName("운영자 상태 API 는 관리자만")
    void 운영자_상태_권한() {
        assertThat(api().send("GET", "/api/v1/admin/ops/status", null, null).status()).isEqualTo(401);
        assertThat(api().send("GET", "/api/v1/admin/ops/status", null, api().newSession()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("대기열 게이지가 메트릭으로 나간다")
    void 대기열_게이지() {
        monitor.check();

        Res gauge = api().send("GET", "/actuator/metrics/generation.queue.depth", null, adminSession());

        assertThat(gauge.status()).isEqualTo(200);
        assertThat(gauge.body()).containsEntry("name", "generation.queue.depth");
    }

    // --- 로그 ------------------------------------------------------------

    @Test
    @DisplayName("로그 출력에서 비밀번호·토큰·서명·원본 이미지가 가려진다")
    void 로그_민감정보_차단(CapturedOutput output) {
        String base64 = "iVBORw0KGgo" + "A".repeat(300);
        LoggerFactory.getLogger("ops.test").warn(
                "로그인 실패 password={} X-Worker-Secret: {} url=https://s3/b/k?X-Amz-Signature={}&x=1 img=data:image/png;base64,{}",
                "hunter2-pass", "worker-secret-value", "deadbeefsig", base64);

        assertThat(output).contains("password=****", "X-Worker-Secret: ****", "X-Amz-Signature=****", "data:<omitted>");
        assertThat(output).doesNotContain("hunter2-pass", "worker-secret-value", "deadbeefsig", base64);
    }

    @Test
    @DisplayName("요청 로그 문맥에 requestId 와 jobId 가 붙는다")
    void 로그_문맥(CapturedOutput output) {
        String jobId = UUID.randomUUID().toString();
        api().sendWithHeaders("POST", "/internal/v1/generation-jobs/" + jobId + "/heartbeat",
                Map.of("status", "GENERATING", "progressPercent", 40), withLease("x"));

        // 404 처리 로그나 worker 보고 로그 어디든 문맥이 같은 줄에 붙어 나온다
        assertThat(output.toString().lines()
                .filter(line -> line.contains("job=" + jobId))
                .filter(line -> line.contains("worker=test-worker"))
                .filter(line -> line.matches(".*rid=[0-9a-f-]{36}.*")))
                .isNotEmpty();
    }

    // --- 정상 종료 --------------------------------------------------------

    @Test
    @DisplayName("정상 종료가 시작되면 readiness 가 트래픽 거부로 바뀌고 graceful 설정이 켜져 있다")
    void 정상_종료() {
        assertThat(environment.getProperty("server.shutdown")).isEqualTo("graceful");
        assertThat(environment.getProperty("spring.task.scheduling.shutdown.await-termination")).isEqualTo("true");

        try {
            shutdown.onClose(new ContextClosedEvent(context));
            assertThat(availability.getReadinessState()).isEqualTo(ReadinessState.REFUSING_TRAFFIC);
            assertThat(api().send("GET", "/actuator/health/readiness", null, null).status()).isEqualTo(503);
            assertThat(api().send("GET", "/actuator/health/liveness", null, null).status())
                    .as("종료 중이어도 프로세스는 살아 있다").isEqualTo(200);
        } finally {
            AvailabilityChangeEvent.publish(context, ReadinessState.ACCEPTING_TRAFFIC);
        }
    }

    // --- 보조 ------------------------------------------------------------

    private static Map<String, String> withLease(String lease) {
        return Map.of("X-Worker-Id", WORKER.get("X-Worker-Id"), "X-Worker-Secret", WORKER.get("X-Worker-Secret"),
                "X-Lease-Token", lease);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> component(Res res, String name) {
        return (Map<String, Object>) res.child("components").get(name);
    }

    @SuppressWarnings("unchecked")
    private static String status(Map<String, Object> components, String name) {
        return (String) ((Map<String, Object>) components.get(name)).get("status");
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> details(Map<String, Object> component) {
        return (Map<String, Object>) component.get("details");
    }

    /** 시각을 조작한 작업을 끝내 두어 다른 테스트의 claim 대상이 되지 않게 한다. */
    private void finish(String jobId) {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status = 'CANCELLED', finished_at = now(),
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL
                 WHERE id = ?::uuid
                """, jobId);
    }

    /** 관리자 권한은 로그인할 때 계정 역할에서 붙으므로 역할을 바꾼 뒤 로그인한다. */
    private String adminSession() {
        String uid = UUID.randomUUID().toString().substring(0, 8);
        String loginId = "o" + uid;
        api().send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", PASSWORD, "nickname", uid), null);
        jdbc.update("""
                UPDATE accounts SET role = 'ADMIN'
                 WHERE id = (SELECT account_id FROM auth_identities WHERE provider_subject = ?)
                """, loginId);
        return api().send("POST", "/api/v1/auth/login",
                Map.of("loginId", loginId, "password", PASSWORD), null).cookie();
    }

    @SuppressWarnings("unchecked")
    private String queueJob(String session) {
        byte[] png = png();
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length, "checksum", ApiClient.sha256(png)), session);
        api().uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, session);
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), session);
        assertThat(created.status()).as("작업 접수 %s", created.body()).isEqualTo(202);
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
