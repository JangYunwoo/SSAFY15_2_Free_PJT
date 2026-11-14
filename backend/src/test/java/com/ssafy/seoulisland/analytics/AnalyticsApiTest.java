package com.ssafy.seoulisland.analytics;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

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
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 베타 분석: 생성 -> 저장 -> 운전 퍼널을 실제 서버·DB·스토리지로 끝까지 돌려 확인한다.
 *
 * <p>확인하는 완료 기준
 * <ol>
 *   <li>생성 시작부터 운전까지 전환율을 계산할 수 있다</li>
 *   <li>실패 단계와 오류 코드를 집계할 수 있다</li>
 *   <li>같은 사건은 한 번만 남는다</li>
 *   <li>개인정보가 남지 않는다</li>
 * </ol>
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AnalyticsApiTest {

    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";
    private static final String PASSWORD = "testpassword1";

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private ActorHasher actors;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    // --- 1. 전환율 -----------------------------------------------------------

    @Test
    @DisplayName("생성 시작부터 운전까지 한 사용자의 흐름이 퍼널에 그대로 잡힌다")
    void 전체_퍼널() {
        Instant from = Instant.now().minusMillis(1);
        Player player = newPlayer(1000);
        String jobId = finishedJob(player, true);

        Res saved = save(player, jobId, UUID.randomUUID().toString());
        assertThat(saved.status()).isEqualTo(201);
        String assetId = (String) saved.body().get("assetId");
        assertThat(selectVehicle(player, assetId).status()).isEqualTo(200);
        Res drive = drive(player, UUID.randomUUID(), assetId);
        assertThat(drive.status()).isEqualTo(202);
        assertThat(drive.body().get("recorded")).isEqualTo(true);

        List<Map<String, Object>> events = events(jobId);
        assertThat(names(events)).containsExactly(
                "generation_started", "generation_succeeded",
                "vehicle_save_started", "vehicle_saved", "vehicle_drive_started");
        assertThat(events).allSatisfy(e -> assertThat(e.get("actor_hash")).isEqualTo(actors.hash(player.uuid())));
        assertThat(sourceOf(events, "vehicle_drive_started")).isEqualTo("CLIENT");
        assertThat(sourceOf(events, "vehicle_saved")).isEqualTo("SERVER");
        assertThat(durationOf(events, "generation_succeeded")).as("생성 처리 시간").isNotNull();
        assertThat(durationOf(events, "vehicle_saved")).as("저장 처리 시간").isNotNull();
        assertThat(durationOf(events, "vehicle_drive_started")).as("저장 -> 첫 운전 시간").isNotNull();

        Res report = report(adminSession(), from, Instant.now().plusSeconds(1));
        assertThat(report.status()).isEqualTo(200);
        Map<String, Object> funnel = report.child("funnel");
        assertThat(num(funnel, "generationStarted")).isEqualTo(1);
        assertThat(num(funnel, "generationSucceeded")).isEqualTo(1);
        assertThat(num(funnel, "saveStarted")).isEqualTo(1);
        assertThat(num(funnel, "vehicleSaved")).isEqualTo(1);
        assertThat(num(funnel, "driveStarted")).isEqualTo(1);
        assertThat(((Number) funnel.get("overallConversionRate")).doubleValue()).isEqualTo(1.0);

        Map<String, Object> generation = stage(report, "GENERATION");
        assertThat(num(generation, "succeeded")).isEqualTo(1);
        assertThat(((Number) generation.get("successRate")).doubleValue()).isEqualTo(1.0);
        @SuppressWarnings("unchecked")
        Map<String, Object> durations = (Map<String, Object>) generation.get("successDurationMs");
        assertThat(num(durations, "count")).isEqualTo(1);
        assertThat(durations.get("p95")).isNotNull();
    }

    @Test
    @DisplayName("남의 작업 id 로 저장을 시도해도 내 퍼널의 전환율은 오르지 않는다")
    void 남의_작업은_퍼널에_섞이지_않는다() {
        Instant from = Instant.now().minusMillis(1);
        Player owner = newPlayer(0);
        Player intruder = newPlayer(1000);
        String jobId = finishedJob(owner, true);

        Res saved = save(intruder, jobId, UUID.randomUUID().toString());
        assertThat(saved.status()).isEqualTo(404);

        Map<String, Object> funnel = report(adminSession(), from, Instant.now().plusSeconds(1)).child("funnel");
        assertThat(num(funnel, "generationStarted")).isEqualTo(1);
        assertThat(num(funnel, "saveStarted")).as("다른 사람이 같은 작업 id 로 남긴 이벤트").isZero();
    }

    // --- 2. 실패 단계와 코드 -------------------------------------------------

    @Test
    @DisplayName("검사 탈락·저장 불가·잘못된 요청이 단계와 코드별로 집계된다")
    void 실패_집계() {
        Instant from = Instant.now().minusMillis(1);
        Player player = newPlayer(0);

        String rejectedJob = finishedJob(player, false);
        String passedJob = finishedJob(player, true);
        Res notReady = save(player, rejectedJob, UUID.randomUUID().toString());
        assertThat(notReady.status()).as("검사에 떨어진 결과는 저장할 수 없다").isEqualTo(422);
        Res badViews = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", upload(player), "viewRole", "BACK"))), player.session());
        assertThat(badViews.status()).isEqualTo(400);

        List<Map<String, Object>> rejected = events(rejectedJob);
        assertThat(names(rejected)).containsExactly(
                "generation_started", "generation_failed", "vehicle_save_started", "vehicle_save_failed");
        assertThat(rejected.get(1).get("failure_code")).isEqualTo("GLB_VALIDATION_FAILED");
        assertThat(rejected.get(1).get("duration_ms")).isNotNull();
        assertThat(rejected.get(3).get("failure_code")).isEqualTo("ARTIFACT_NOT_READY");
        assertThat(names(events(passedJob))).containsExactly("generation_started", "generation_succeeded");

        Res report = report(adminSession(), from, Instant.now().plusSeconds(1));
        List<Map<String, Object>> failures = maps(report, "failures");
        assertThat(failures).anySatisfy(f -> {
            assertThat(f.get("stage")).isEqualTo("GENERATION");
            assertThat(f.get("failureCode")).isEqualTo("GLB_VALIDATION_FAILED");
            assertThat(f.get("beforeJob")).isEqualTo(false);
        });
        assertThat(failures).anySatisfy(f -> {
            assertThat(f.get("stage")).isEqualTo("SAVE");
            assertThat(f.get("failureCode")).isEqualTo("ARTIFACT_NOT_READY");
        });
        assertThat(failures).anySatisfy(f -> {
            assertThat(f.get("stage")).isEqualTo("GENERATION");
            assertThat(f.get("failureCode")).isEqualTo("INVALID_VIEW_SET");
            assertThat(f.get("beforeJob")).isEqualTo(true);
        });

        Map<String, Object> generation = stage(report, "GENERATION");
        assertThat(num(generation, "succeeded")).isEqualTo(1);
        assertThat(num(generation, "failed")).isEqualTo(1);
        assertThat(num(generation, "rejected")).isEqualTo(1);
        assertThat(((Number) generation.get("failureRate")).doubleValue()).isEqualTo(0.5);
        Map<String, Object> saveStage = stage(report, "SAVE");
        assertThat(num(saveStage, "failed")).isEqualTo(1);
        assertThat(((Number) saveStage.get("failureRate")).doubleValue()).isEqualTo(1.0);
    }

    @Test
    @DisplayName("대기 중 취소는 CANCELLED 로, 사용자 재생성은 같은 작업의 새 회차로 남는다")
    void 취소와_재생성() {
        Player player = newPlayer(0);
        drainQueue();
        String cancelled = queueJob(player);
        assertThat(api().send("POST", "/api/v1/generation-jobs/" + cancelled + "/cancel", null,
                player.session()).status()).isEqualTo(204);

        List<Map<String, Object>> cancelEvents = events(cancelled);
        assertThat(names(cancelEvents)).containsExactly("generation_started", "generation_failed");
        assertThat(cancelEvents.get(1).get("failure_code")).isEqualTo("CANCELLED");

        String failed = finishedJob(player, false);
        Res retried = api().send("POST", "/api/v1/generation-jobs/" + failed + "/retry", null, player.session());
        assertThat(retried.status()).isEqualTo(202);

        assertThat(names(events(failed))).containsExactly(
                "generation_started", "generation_failed", "generation_started");
    }

    // --- 3. 중복 없음 -------------------------------------------------------

    @Test
    @DisplayName("같은 저장 키 재전송·운전 이벤트 반복 전송은 한 번만 남는다")
    void 중복_없음() {
        Player player = newPlayer(1000);
        String jobId = finishedJob(player, true);
        String key = UUID.randomUUID().toString();

        assertThat(save(player, jobId, key).status()).isEqualTo(201);
        assertThat(save(player, jobId, key).status()).as("같은 키 재전송은 저장된 응답").isEqualTo(201);
        Res again = save(player, jobId, UUID.randomUUID().toString());
        assertThat(again.status()).as("다른 키로 다시 사기").isEqualTo(409);
        String assetId = (String) save(player, jobId, key).body().get("assetId");

        UUID eventId = UUID.randomUUID();
        assertThat(drive(player, eventId, assetId).body().get("recorded")).isEqualTo(true);
        assertThat(drive(player, eventId, assetId).body().get("recorded")).as("같은 이벤트 재전송").isEqualTo(false);
        assertThat(drive(player, UUID.randomUUID(), assetId).body().get("recorded")).as("두 번째 운전").isEqualTo(false);

        Map<String, Long> counts = events(jobId).stream()
                .collect(Collectors.groupingBy(e -> (String) e.get("event_name"), Collectors.counting()));
        assertThat(counts).containsEntry("generation_started", 1L)
                .containsEntry("generation_succeeded", 1L)
                .containsEntry("vehicle_save_started", 2L) // 키 두 개 = 시도 두 번
                .containsEntry("vehicle_saved", 1L)
                .containsEntry("vehicle_save_failed", 1L)
                .containsEntry("vehicle_drive_started", 1L);
        assertThat(jdbc.queryForObject(
                "SELECT count(*) - count(DISTINCT dedup_key) FROM analytics_events", Long.class)).isZero();
    }

    // --- 4. 개인정보 없음 ---------------------------------------------------

    @Test
    @DisplayName("이벤트에는 사용자 id·로그인 id·닉네임·멱등 키·파일 경로·URL 이 남지 않는다")
    void 개인정보_없음() {
        Player player = newPlayer(1000);
        String jobId = finishedJob(player, true);
        String key = "raw-key-" + UUID.randomUUID();
        String assetId = (String) save(player, jobId, key).body().get("assetId");
        drive(player, UUID.randomUUID(), assetId);

        String dump = jdbc.queryForList("SELECT * FROM analytics_events WHERE actor_hash = ?",
                actors.hash(player.uuid())).toString();

        assertThat(dump).isNotBlank()
                .doesNotContain(player.id())
                .doesNotContain(player.nickname())
                .doesNotContain(key)
                .doesNotContain(assetId)
                .doesNotContain("uploads/")
                .doesNotContain("http")
                .doesNotContain("@");
        assertThat(jdbc.queryForList("""
                SELECT column_name FROM information_schema.columns
                 WHERE table_name = 'analytics_events' ORDER BY column_name
                """, String.class))
                .as("자유 문장·원본·토큰을 담을 컬럼이 없다")
                .containsExactlyInAnyOrder("event_id", "event_name", "source", "stage", "actor_hash", "job_id",
                        "duration_ms", "failure_code", "dedup_key", "client_event_id", "occurred_at");
    }

    // --- 클라이언트 이벤트 검증 ----------------------------------------------

    @Test
    @DisplayName("클라이언트 이벤트는 허용 목록·소유 확인을 거친다")
    void 클라이언트_이벤트_검증() {
        Player owner = newPlayer(1000);
        Player other = newPlayer(0);
        String jobId = finishedJob(owner, true);
        String assetId = (String) save(owner, jobId, UUID.randomUUID().toString()).body().get("assetId");

        assertThat(drive(other, UUID.randomUUID(), assetId).body().get("recorded"))
                .as("남의 차").isEqualTo(false);
        assertThat(drive(owner, UUID.randomUUID(), UUID.randomUUID().toString()).body().get("recorded"))
                .as("없는 차").isEqualTo(false);
        assertThat(names(events(jobId))).doesNotContain("vehicle_drive_started");

        Res unknown = api().send("POST", "/api/v1/analytics/events", Map.of(
                "eventId", UUID.randomUUID(), "eventName", "vehicle_saved", "vehicleAssetId", assetId),
                owner.session());
        assertThat(unknown.status()).as("서버가 기록하는 이벤트는 받지 않는다").isEqualTo(400);

        Res badId = api().send("POST", "/api/v1/analytics/events", Map.of(
                "eventId", "not-a-uuid", "eventName", "vehicle_drive_started", "vehicleAssetId", assetId),
                owner.session());
        assertThat(badId.status()).isEqualTo(400);

        Res anonymous = api().send("POST", "/api/v1/analytics/events", Map.of(
                "eventId", UUID.randomUUID(), "eventName", "vehicle_drive_started", "vehicleAssetId", assetId),
                null);
        assertThat(anonymous.status()).isEqualTo(401);
    }

    @Test
    @DisplayName("집계 API 는 관리자만 볼 수 있고 기간을 검사한다")
    void 관리자_권한() {
        Player user = newPlayer(0);
        String path = "/api/v1/admin/analytics/funnel";

        assertThat(api().send("GET", path, null, null).status()).isEqualTo(401);
        assertThat(api().send("GET", path, null, user.session()).status()).isEqualTo(403);

        String admin = adminSession();
        assertThat(api().send("GET", path, null, admin).status()).as("기본 기간 7일").isEqualTo(200);
        assertThat(report(admin, Instant.now(), Instant.now().minusSeconds(60)).status()).isEqualTo(400);
        assertThat(report(admin, Instant.now().minusSeconds(100L * 24 * 3600), Instant.now()).status())
                .isEqualTo(400);
    }

    // --- 도우미 -------------------------------------------------------------

    record Player(String session, String id, String nickname) {
        UUID uuid() {
            return UUID.fromString(id);
        }
    }

    private Player newPlayer(long coins) {
        String session = api().newSession();
        Res me = api().send("GET", "/api/v1/me", null, session);
        String id = (String) me.child("player").get("id");
        String nickname = (String) me.child("player").get("nickname");
        jdbc.update("UPDATE players SET coin_balance = ? WHERE id = ?::uuid", coins, id);
        return new Player(session, id, nickname);
    }

    /** 관리자 여부는 요청마다 DB 역할로 본다. 가입 -> 역할 변경 -> 로그인 순서는 어느 쪽이든 통한다. */
    private String adminSession() {
        String uid = UUID.randomUUID().toString().substring(0, 8);
        String loginId = "a" + uid;
        api().send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", PASSWORD, "nickname", uid), null);
        jdbc.update("""
                UPDATE accounts SET role = 'ADMIN'
                 WHERE id = (SELECT account_id FROM auth_identities WHERE provider_subject = ?)
                """, loginId);
        return api().send("POST", "/api/v1/auth/login",
                Map.of("loginId", loginId, "password", PASSWORD), null).cookie();
    }

    private Res report(String session, Instant from, Instant to) {
        return api().send("GET", "/api/v1/admin/analytics/funnel?from=" + from + "&to=" + to, null, session);
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> maps(Res res, String key) {
        return res.list(key).stream().map(item -> (Map<String, Object>) item).toList();
    }

    private static Map<String, Object> stage(Res report, String stage) {
        return maps(report, "stages").stream()
                .filter(s -> stage.equals(s.get("stage")))
                .findFirst().orElseThrow();
    }

    private List<Map<String, Object>> events(String jobId) {
        return jdbc.queryForList("""
                SELECT event_name, source, actor_hash, failure_code, duration_ms
                  FROM analytics_events WHERE job_id = ?::uuid ORDER BY occurred_at, event_name
                """, jobId);
    }

    private static List<String> names(List<Map<String, Object>> events) {
        return events.stream().map(e -> (String) e.get("event_name")).toList();
    }

    private static Object sourceOf(List<Map<String, Object>> events, String name) {
        return events.stream().filter(e -> name.equals(e.get("event_name"))).findFirst().orElseThrow().get("source");
    }

    private static Object durationOf(List<Map<String, Object>> events, String name) {
        return events.stream().filter(e -> name.equals(e.get("event_name"))).findFirst().orElseThrow()
                .get("duration_ms");
    }

    private static long num(Map<String, Object> map, String key) {
        return ((Number) map.get(key)).longValue();
    }

    private Res save(Player player, String jobId, String key) {
        return api().sendWithHeaders("POST", "/api/v1/generation-jobs/" + jobId + "/save", null,
                Map.of("Idempotency-Key", key, "Cookie", player.session()));
    }

    private Res selectVehicle(Player player, String assetId) {
        String worldId = jdbc.queryForObject("SELECT id::text FROM worlds WHERE code='seoul-island'", String.class);
        return api().send("PUT", "/api/v1/me/worlds/" + worldId + "/active-vehicle",
                Map.of("vehicleAssetId", assetId), player.session());
    }

    private Res drive(Player player, UUID eventId, String assetId) {
        return api().send("POST", "/api/v1/analytics/events", Map.of(
                "eventId", eventId.toString(),
                "eventName", "vehicle_drive_started",
                "vehicleAssetId", assetId), player.session());
    }

    /** 업로드 -> 작업 -> worker 완료까지 돌려 끝난 작업을 만든다. */
    @SuppressWarnings("unchecked")
    private String finishedJob(Player player, boolean shouldPass) {
        drainQueue();
        String jobId = queueJob(player);
        Res claimed = api().sendWithHeaders("POST", "/internal/v1/generation-jobs/claim",
                com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), workerHeaders(null));
        Map<String, Object> model = (Map<String, Object>) claimed.child("upload").get("model");
        Map<String, Object> thumbnail = (Map<String, Object>) claimed.child("upload").get("thumbnail");

        byte[] glb = shouldPass ? GlbFixtures.car() : GlbFixtures.car(0.9, 4.3, 1.8, 1.45);
        api().uploadTo((String) model.get("url"), (String) model.get("method"),
                (Map<String, String>) model.get("requiredHeaders"), glb);
        api().uploadTo((String) thumbnail.get("url"), (String) thumbnail.get("method"),
                (Map<String, String>) thumbnail.get("requiredHeaders"), png());

        Res done = api().sendWithHeaders("POST", "/internal/v1/generation-jobs/" + jobId + "/complete", Map.of(
                "modelFileId", model.get("fileId"),
                "thumbnailFileId", thumbnail.get("fileId"),
                "polygonCount", 1000, "fileSizeBytes", glb.length,
                "widthM", "1.80", "heightM", "1.45", "lengthM", "4.30",
                "metadata", Map.of("seed", 1234)),
                workerHeaders((String) claimed.body().get("leaseToken")));
        if (done.status() != 200) {
            throw new IllegalStateException("완료 보고 실패: " + done.body());
        }
        return jobId;
    }

    private void drainQueue() {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status='CANCELLED', finished_at=COALESCE(finished_at, now()),
                       leased_by=NULL, lease_token_hash=NULL, lease_expires_at=NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);
    }

    private String queueJob(Player player) {
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", upload(player), "viewRole", "FRONT"))), player.session());
        if (created.status() != 202) {
            throw new IllegalStateException("작업 생성 실패: " + created.body());
        }
        return (String) created.body().get("jobId");
    }

    @SuppressWarnings("unchecked")
    private String upload(Player player) {
        byte[] png = png();
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), player.session());
        api().uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, player.session());
        return fileId;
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
