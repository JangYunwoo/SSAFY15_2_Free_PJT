package com.ssafy.seoulisland.generation.charge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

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
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.generation.GenerationJob;
import com.ssafy.seoulisland.generation.GenerationJobRepository;
import com.ssafy.seoulisland.generation.validation.GlbFixtures;
import com.ssafy.seoulisland.generation.worker.GenerationJobRecovery;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.identity.GamePlayerRepository;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * AI 자동차 생성 비용의 차감·확정·환불 (D-26).
 *
 * <p>잔액·원장·정산 행을 HTTP 응답이 아니라 DB 에서 직접 읽어 확인한다. 응답이 맞아도
 * 원장이 두 줄 생겼다면 그것이 결함이기 때문이다.
 *
 * <p>비용은 100 코인으로 켠다. 다른 테스트는 무료 설정(application-test.yml)으로 돈다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
@TestPropertySource(properties = {"app.generation.cost-coins=100", "app.generation.recovery-interval-ms=3600000"})
class GenerationChargeTest {

    private static final long PRICE = 100;
    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private TransactionTemplate tx;

    @Autowired
    private GenerationChargeService billing;

    @Autowired
    private GenerationJobRepository jobs;

    @Autowired
    private GamePlayerRepository players;

    @Autowired
    private GenerationJobRecovery recovery;

    @Autowired
    private com.ssafy.seoulisland.generation.worker.UnavailableGenerationRecovery unavailableRecovery;

    @Test
    void unavailable_worker_rejects_before_charging_or_queuing() {
        Player me = newPlayer(1000);
        String file = uploadClean(me);
        jdbc.update("DELETE FROM vehicle_worker_capabilities");
        var request = Map.of("inputs", List.of(Map.of("fileId",file,"viewRole","FRONT")));
        var headers=Map.of("Cookie",me.session(),"Idempotency-Key","offline-admission-"+UUID.randomUUID());
        Res denied = api().sendWithHeaders("POST","/api/v1/generation-jobs",request,headers);
        assertThat(denied.status()).isEqualTo(503);
        assertThat(denied.code()).isEqualTo("GENERATION_WORKER_UNAVAILABLE");
        assertThat(balance(me)).isEqualTo(1000);
        assertThat(ledger(me)).isEmpty();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM generation_jobs WHERE requester_player_id=?::uuid",Integer.class,me.id())).isZero();
        com.ssafy.seoulisland.support.GenerationFixtures.ready(api());
        jdbc.update("UPDATE vehicle_worker_capabilities SET last_seen_at=now()-interval '31 seconds'");
        assertThat(api().sendWithHeaders("POST","/api/v1/generation-jobs",request,headers).status()).isEqualTo(503);
        assertThat(balance(me)).isEqualTo(1000);
    }

    @Test
    void accepted_idempotent_request_replays_while_worker_is_offline() {
        Player me=newPlayer(1000); String file=uploadClean(me), key="offline-replay-"+UUID.randomUUID();
        Res first=create(me,file,key); assertThat(first.status()).isEqualTo(202);
        jdbc.update("DELETE FROM vehicle_worker_capabilities");
        Res replay=api().sendWithHeaders("POST","/api/v1/generation-jobs",
            Map.of("inputs",List.of(Map.of("fileId",file,"viewRole","FRONT"))),Map.of("Cookie",me.session(),"Idempotency-Key",key));
        assertThat(replay.status()).isEqualTo(202);
        assertThat(replay.body().get("jobId")).isEqualTo(first.body().get("jobId"));
        assertThat(balance(me)).isEqualTo(900);
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100");
    }

    @Test
    void disconnected_queued_admission_refunds_exactly_once_but_ready_or_legacy_is_preserved() {
        Player me=newPlayer(1000);
        String job=(String)create(me,uploadClean(me),"disconnect-"+UUID.randomUUID()).body().get("jobId");
        jdbc.update("UPDATE generation_jobs SET created_at=now()-interval '11 minutes',heartbeat_at=NULL WHERE id=?::uuid",job);
        assertThat(unavailableRecovery.recoverNow()).isZero(); // initialized worker still ready
        jdbc.update("DELETE FROM vehicle_worker_capabilities");
        jdbc.update("UPDATE generation_jobs SET admission_protocol_version=NULL WHERE id=?::uuid",job);
        assertThat(unavailableRecovery.recoverNow()).isZero(); // old admissions keep their old policy
        jdbc.update("UPDATE generation_jobs SET admission_protocol_version=3 WHERE id=?::uuid",job);
        assertThat(unavailableRecovery.recoverNow()).isEqualTo(1);
        assertThat(jobStatus(job)).isEqualTo("FAILED");
        assertThat(chargeStatus(job)).isEqualTo("REFUNDED");
        assertThat(balance(me)).isEqualTo(1000);
        assertThat(unavailableRecovery.recoverNow()).isZero();
        assertThat(balance(me)).isEqualTo(1000);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM generation_charges WHERE generation_job_id=?::uuid",Integer.class,job)).isEqualTo(1);
    }

    @Test
    void unavailable_worker_retry_preserves_refunded_balance_and_attempt_state() {
        Player me=newPlayer(1000);
        String job=(String)create(me,uploadClean(me),"offline-retry-"+UUID.randomUUID()).body().get("jobId");
        Claimed claimed=claim(job); assertThat(fail(claimed,false).status()).isEqualTo(200);
        assertThat(balance(me)).isEqualTo(1000);
        jdbc.update("DELETE FROM vehicle_worker_capabilities");
        var before=jdbc.queryForMap("SELECT status,attempt_count FROM generation_jobs WHERE id=?::uuid",job);
        Res retry=api().send("POST","/api/v1/generation-jobs/"+job+"/retry",null,me.session());
        assertThat(retry.status()).isEqualTo(503);
        assertThat(balance(me)).isEqualTo(1000);
        assertThat(jdbc.queryForMap("SELECT status,attempt_count FROM generation_jobs WHERE id=?::uuid",job)).isEqualTo(before);
    }

    @Test
    void concurrent_unavailable_recovery_refunds_only_one_time() throws Exception {
        Player me=newPlayer(1000);
        String job=(String)create(me,uploadClean(me),"concurrent-disconnect-"+UUID.randomUUID()).body().get("jobId");
        jdbc.update("UPDATE generation_jobs SET created_at=now()-interval '11 minutes',heartbeat_at=NULL WHERE id=?::uuid",job);
        jdbc.update("DELETE FROM vehicle_worker_capabilities");
        var start=new CountDownLatch(1);
        ExecutorService pool=Executors.newFixedThreadPool(2);
        try {
            Callable<Integer> action=()->{start.await();return unavailableRecovery.recoverNow();};
            var first=pool.submit(action);var second=pool.submit(action);start.countDown();
            assertThat(first.get(30,java.util.concurrent.TimeUnit.SECONDS)+second.get(30,java.util.concurrent.TimeUnit.SECONDS)).isEqualTo(1);
        } finally { pool.shutdownNow(); }
        assertThat(jobStatus(job)).isEqualTo("FAILED");
        assertThat(chargeStatus(job)).isEqualTo("REFUNDED");
        assertThat(balance(me)).isEqualTo(1000);
        assertThat(ledger(me)).hasSize(2); // one debit and one refund, no duplicate settlement
    }

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    /** worker claim 은 가장 오래된 QUEUED 를 집는다. 다른 테스트가 남긴 작업이 끼지 않게 비운다. */
    @BeforeEach
    void drainQueue() {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status='CANCELLED', finished_at=COALESCE(finished_at, now()),
                       leased_by=NULL, lease_token_hash=NULL, lease_expires_at=NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);
    }

    // --- 정상 -------------------------------------------------------------

    @Test
    @DisplayName("접수하면 서버 설정 금액만큼 빠지고, 성공하면 확정되며 더 빠지지 않는다")
    void 정상_생성과_확정() {
        Player me = newPlayer(1000);
        Res created = create(me, uploadClean(me), "k-" + UUID.randomUUID());

        assertThat(created.status()).isEqualTo(202);
        assertThat(((Number) created.body().get("chargedCoins")).longValue()).isEqualTo(PRICE);
        assertThat(((Number) created.body().get("coinBalance")).longValue()).isEqualTo(900);
        String jobId = (String) created.body().get("jobId");
        assertThat(balance(me)).isEqualTo(900);
        assertThat(chargeStatus(jobId)).isEqualTo("HELD");
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100");

        Claimed claimed = claim(jobId);
        Res done = complete(claimed, GlbFixtures.car());
        assertThat(done.body().get("status")).isEqualTo("SUCCEEDED");

        assertThat(chargeStatus(jobId)).isEqualTo("CAPTURED");
        assertThat(balance(me)).isEqualTo(900);
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100");
        Map<String, Object> row = jdbc.queryForMap(
                "SELECT player_id::text AS player, amount, settled_job_status, settled_at FROM generation_charges"
                        + " WHERE generation_job_id = ?::uuid", jobId);
        assertThat(row.get("player")).isEqualTo(me.id());
        assertThat(((Number) row.get("amount")).longValue()).isEqualTo(PRICE);
        assertThat(row.get("settled_job_status")).isEqualTo("SUCCEEDED");
        assertThat(row.get("settled_at")).isNotNull();

        Res detail = api().send("GET", "/api/v1/generation-jobs/" + jobId, null, me.session());
        assertThat(detail.child("charge").get("status")).isEqualTo("CAPTURED");
        assertThat(((Number) detail.child("charge").get("amount")).longValue()).isEqualTo(PRICE);
    }

    @Test
    @DisplayName("클라이언트가 금액·잔액을 보내도 서버 설정 금액이 빠진다")
    void 클라이언트_금액_무시() {
        Player me = newPlayer(1000);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("inputs", List.of(Map.of("fileId", uploadClean(me), "viewRole", "FRONT")));
        body.put("price", 1);
        body.put("chargedCoins", 1);
        body.put("coinBalance", 999999);
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submitHeaders(api(), body,
                Map.of("Cookie", me.session(), "Idempotency-Key", "k-" + UUID.randomUUID()));

        assertThat(created.status()).isEqualTo(202);
        assertThat(((Number) created.body().get("chargedCoins")).longValue()).isEqualTo(PRICE);
        assertThat(balance(me)).isEqualTo(900);
    }

    // --- 거절 -------------------------------------------------------------

    @Test
    @DisplayName("코인이 모자라면 작업을 만들지 않고 아무것도 빼지 않는다")
    void 포인트_부족() {
        Player me = newPlayer(PRICE - 1);
        Res created = create(me, uploadClean(me), "k-" + UUID.randomUUID());

        assertThat(created.status()).isEqualTo(422);
        assertThat(created.code()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(((Number) created.details().get("price")).longValue()).isEqualTo(PRICE);
        assertThat(balance(me)).isEqualTo(PRICE - 1);
        assertThat(jobCount(me)).isZero();
        assertThat(ledger(me)).isEmpty();
        assertThat(operationCount(me)).isZero();
    }

    @Test
    @DisplayName("유료 설정에서 Idempotency-Key 없이 보내면 거부한다")
    void 키_없음() {
        Player me = newPlayer(1000);
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", uploadClean(me), "viewRole", "FRONT"))), me.session());

        assertThat(created.status()).isEqualTo(400);
        assertThat(created.code()).isEqualTo("INVALID_REQUEST");
        assertThat(balance(me)).isEqualTo(1000);
        assertThat(jobCount(me)).isZero();
    }

    // --- 실패·취소 환불 -------------------------------------------------------

    @Test
    @DisplayName("worker 가 최종 실패를 보고하면 차감액을 돌려준다")
    void 생성_실패_환불() {
        Player me = newPlayer(1000);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");
        Claimed claimed = claim(jobId);

        Res failed = fail(claimed, false);
        assertThat(failed.body().get("status")).isEqualTo("FAILED");

        assertThat(chargeStatus(jobId)).isEqualTo("REFUNDED");
        assertThat(balance(me)).isEqualTo(1000);
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100", "REFUND:100");
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM generation_charges c
                  JOIN coin_transactions t ON t.id = c.refund_transaction_id
                 WHERE c.generation_job_id = ?::uuid AND t.reason_id = c.generation_job_id
                """, Integer.class, jobId)).isEqualTo(1);
    }

    @Test
    @DisplayName("시스템 재시도로 대기열에 돌아가면 환불하지 않고 묶어 둔다")
    void 시스템_재시도는_유지() {
        Player me = newPlayer(1000);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");
        Claimed claimed = claim(jobId);

        Res failed = fail(claimed, true);
        assertThat(failed.body().get("status")).isEqualTo("QUEUED");

        assertThat(chargeStatus(jobId)).isEqualTo("HELD");
        assertThat(balance(me)).isEqualTo(900);
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100");
    }

    @Test
    @DisplayName("GLB 검사에 떨어지면 환불한다")
    void 검사_실패_환불() {
        Player me = newPlayer(1000);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");
        Claimed claimed = claim(jobId);

        // 바닥이 y=0 이 아니라 공중에 뜬 차
        Res done = complete(claimed, GlbFixtures.car(1.0, 4.3, 1.8, 1.45));
        assertThat(done.body().get("status")).isEqualTo("FAILED");

        assertThat(chargeStatus(jobId)).isEqualTo("REFUNDED");
        assertThat(balance(me)).isEqualTo(1000);
    }

    @Test
    @DisplayName("대기 중 취소는 즉시 환불하고, 다시 취소해도 한 번만 돌려준다")
    void 대기_취소_환불() {
        Player me = newPlayer(1000);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");

        Res cancelled = api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, me.session());
        assertThat(cancelled.status()).isEqualTo(204);
        Res again = api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, me.session());
        assertThat(again.status()).isEqualTo(422);

        assertThat(chargeStatus(jobId)).isEqualTo("REFUNDED");
        assertThat(balance(me)).isEqualTo(1000);
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100", "REFUND:100");
    }

    @Test
    @DisplayName("실행 중 취소는 worker 가 손을 뗀 뒤 임대 회수 때 환불한다")
    void 실행중_취소_환불() {
        Player me = newPlayer(1000);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");
        claim(jobId);

        api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, me.session());
        assertThat(chargeStatus(jobId)).isEqualTo("HELD");
        assertThat(balance(me)).isEqualTo(900);

        // worker 는 취소를 보고 아무 보고 없이 작업을 놓는다 → 임대 만료
        expireLease(jobId);
        recovery.recoverExpiredLeases();

        assertThat(jobStatus(jobId)).isEqualTo("CANCELLED");
        assertThat(chargeStatus(jobId)).isEqualTo("REFUNDED");
        assertThat(balance(me)).isEqualTo(1000);
    }

    @Test
    @DisplayName("재시도 예산을 다 쓴 채 임대가 끊기면 TIMEOUT 으로 끝내고 환불한다")
    void 시간초과_환불() {
        Player me = newPlayer(1000);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");
        claim(jobId);
        jdbc.update("UPDATE generation_jobs SET attempt_count = 99 WHERE id = ?::uuid", jobId);

        expireLease(jobId);
        recovery.recoverExpiredLeases();

        assertThat(jobStatus(jobId)).isEqualTo("TIMEOUT");
        assertThat(chargeStatus(jobId)).isEqualTo("REFUNDED");
        assertThat(balance(me)).isEqualTo(1000);
    }

    @Test
    @DisplayName("사용자 재생성은 새 시도라 다시 받고, 코인이 모자라면 상태를 바꾸지 않는다")
    void 재생성_재청구() {
        Player me = newPlayer(150);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");
        fail(claim(jobId), false);
        assertThat(balance(me)).isEqualTo(150);

        Res retried = api().send("POST", "/api/v1/generation-jobs/" + jobId + "/retry", null, me.session());
        assertThat(retried.status()).isEqualTo(202);
        assertThat(((Number) retried.body().get("chargedCoins")).longValue()).isEqualTo(PRICE);
        assertThat(balance(me)).isEqualTo(50);
        assertThat(jdbc.queryForList("SELECT charge_seq || ':' || status FROM generation_charges"
                + " WHERE generation_job_id = ?::uuid ORDER BY charge_seq", String.class, jobId))
                .containsExactly("0:REFUNDED", "1:HELD");

        // 두 번째 시도도 실패 → 환불 후 잔액 150, 그런데 잔액을 50 으로 낮추면 재생성 불가
        fail(claim(jobId), false);
        assertThat(balance(me)).isEqualTo(150);
        jdbc.update("UPDATE players SET coin_balance = 50 WHERE id = ?::uuid", me.id());
        Res poor = api().send("POST", "/api/v1/generation-jobs/" + jobId + "/retry", null, me.session());
        assertThat(poor.status()).isEqualTo(422);
        assertThat(poor.code()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(jobStatus(jobId)).isEqualTo("FAILED");
        assertThat(balance(me)).isEqualTo(50);
    }

    // --- 중복 -------------------------------------------------------------

    @Test
    @DisplayName("같은 키로 다시 보내면 같은 작업을 돌려주고 한 번만 뺀다")
    void 같은_요청_반복() {
        Player me = newPlayer(1000);
        String fileId = uploadClean(me);
        String key = "k-" + UUID.randomUUID();

        Res first = create(me, fileId, key);
        Res second = create(me, fileId, key);

        assertThat(first.status()).isEqualTo(202);
        assertThat(second.status()).isEqualTo(202);
        assertThat(second.body().get("jobId")).isEqualTo(first.body().get("jobId"));
        assertThat(balance(me)).isEqualTo(900);
        assertThat(jobCount(me)).isEqualTo(1);
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100");
    }

    @Test
    @DisplayName("같은 키로 다른 요청을 보내면 409 이고 아무것도 빼지 않는다")
    void 같은_키_다른_요청() {
        Player me = newPlayer(1000);
        String key = "k-" + UUID.randomUUID();
        String firstJob = (String) create(me, uploadClean(me), key).body().get("jobId");
        api().send("POST", "/api/v1/generation-jobs/" + firstJob + "/cancel", null, me.session());

        Res reused = create(me, uploadClean(me), key);

        assertThat(reused.status()).isEqualTo(409);
        assertThat(reused.code()).isEqualTo("IDEMPOTENCY_KEY_REUSED");
        assertThat(balance(me)).isEqualTo(1000);
        assertThat(jobCount(me)).isEqualTo(1);
    }

    @Test
    @DisplayName("성공 보고가 두 번 와도 한 번만 정산한다")
    void 성공_콜백_반복() {
        Player me = newPlayer(1000);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");
        Claimed claimed = claim(jobId);
        byte[] glb = GlbFixtures.car();

        Res first = complete(claimed, glb);
        Res second = complete(claimed, glb);

        assertThat(first.body().get("status")).isEqualTo("SUCCEEDED");
        assertThat(second.status()).isEqualTo(409);
        assertThat(second.code()).isEqualTo("LEASE_INVALID");

        // 서비스 정산을 직접 여러 번 불러도 이미 확정된 비용은 다시 움직이지 않는다
        for (int i = 0; i < 3; i++) {
            tx.executeWithoutResult(status -> billing.settle(jobs.findById(UUID.fromString(jobId)).orElseThrow()));
        }
        assertThat(chargeStatus(jobId)).isEqualTo("CAPTURED");
        assertThat(balance(me)).isEqualTo(900);
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100");
    }

    @Test
    @DisplayName("환불 정산을 여러 번 불러도 한 번만 돌려준다")
    void 환불_반복() {
        Player me = newPlayer(1000);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");
        fail(claim(jobId), false);

        for (int i = 0; i < 3; i++) {
            tx.executeWithoutResult(status -> billing.settle(jobs.findById(UUID.fromString(jobId)).orElseThrow()));
        }
        assertThat(balance(me)).isEqualTo(1000);
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100", "REFUND:100");
    }

    // --- 동시성 -----------------------------------------------------------

    @Test
    @DisplayName("서로 다른 키로 동시에 여러 번 접수해도 하나만 받고 잔액은 음수가 되지 않는다")
    void 동시_생성_요청() throws Exception {
        Player me = newPlayer(250);
        List<String> fileIds = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            fileIds.add(uploadClean(me, 40 + i));
        }

        List<Res> results = concurrently(fileIds.stream()
                .<Callable<Res>>map(fileId -> () -> create(me, fileId, "k-" + UUID.randomUUID()))
                .toList());

        long accepted = results.stream().filter(res -> res.status() == 202).count();
        assertThat(accepted).isEqualTo(1);
        assertThat(results).allSatisfy(res -> assertThat(res.status()).isIn(202, 422, 429));
        assertThat(balance(me)).isEqualTo(150);
        assertThat(ledgerSum(me)).isEqualTo(-100);
        assertThat(heldCount(me)).isEqualTo(1);
    }

    @Test
    @DisplayName("같은 키로 동시에 보내도 작업·차감은 한 번이다")
    void 같은_키_동시_요청() throws Exception {
        Player me = newPlayer(1000);
        String fileId = uploadClean(me);
        String key = "k-" + UUID.randomUUID();

        List<Callable<Res>> calls = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            calls.add(() -> create(me, fileId, key));
        }
        List<Res> results = concurrently(calls);

        assertThat(results).allSatisfy(res -> assertThat(res.status()).isIn(202, 409));
        assertThat(results.stream().filter(res -> res.status() == 202)
                .map(res -> res.body().get("jobId")).distinct().count()).isEqualTo(1);
        assertThat(jobCount(me)).isEqualTo(1);
        assertThat(balance(me)).isEqualTo(900);
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100");
    }

    @Test
    @DisplayName("같은 작업에 취소 여러 번이 동시에 와도 환불은 한 번이다")
    void 동시_취소() throws Exception {
        Player me = newPlayer(1000);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");

        List<Callable<Res>> calls = new ArrayList<>();
        for (int i = 0; i < 5; i++) {
            calls.add(() -> api().send("POST", "/api/v1/generation-jobs/" + jobId + "/cancel", null, me.session()));
        }
        List<Res> results = concurrently(calls);

        assertThat(results.stream().filter(res -> res.status() == 204).count()).isEqualTo(1);
        assertThat(balance(me)).isEqualTo(1000);
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100", "REFUND:100");
    }

    // --- 롤백 -------------------------------------------------------------

    @Test
    @DisplayName("환불 도중 오류가 나면 작업 상태·잔액·원장이 함께 되돌아간다")
    void 환불_중_오류_롤백() {
        Player me = newPlayer(1000);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");

        assertThatThrownBy(() -> tx.executeWithoutResult(status -> {
            GenerationJob job = jobs.findByIdForUpdate(UUID.fromString(jobId)).orElseThrow();
            job.fail("BOOM", "테스트용 오류", java.time.Instant.now());
            billing.settle(job);
            throw new IllegalStateException("정산 뒤 커밋 전 오류");
        })).isInstanceOf(IllegalStateException.class);

        assertThat(jobStatus(jobId)).isEqualTo("QUEUED");
        assertThat(chargeStatus(jobId)).isEqualTo("HELD");
        assertThat(balance(me)).isEqualTo(900);
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100");
    }

    @Test
    @DisplayName("차감 도중 오류가 나면 잔액·원장·정산 행이 남지 않는다")
    void 차감_중_오류_롤백() {
        Player me = newPlayer(1000);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");
        fail(claim(jobId), false);
        assertThat(balance(me)).isEqualTo(1000);

        assertThatThrownBy(() -> tx.executeWithoutResult(status -> {
            GenerationJob job = jobs.findByIdForUpdate(UUID.fromString(jobId)).orElseThrow();
            GamePlayer wallet = players.findByIdForUpdate(UUID.fromString(me.id())).orElseThrow();
            job.requeueForUserRetry(java.time.Instant.now());
            billing.hold(wallet, job, null);
            throw new IllegalStateException("차감 뒤 커밋 전 오류");
        })).isInstanceOf(IllegalStateException.class);

        assertThat(jobStatus(jobId)).isEqualTo("FAILED");
        assertThat(balance(me)).isEqualTo(1000);
        assertThat(ledger(me)).containsExactly("VEHICLE_GENERATION:-100", "REFUND:100");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM generation_charges WHERE generation_job_id = ?::uuid",
                Integer.class, jobId)).isEqualTo(1);
    }

    @Test
    @DisplayName("DB 제약이 잔액 음수와 같은 시도의 이중 청구를 막는다")
    void DB_제약() {
        Player me = newPlayer(1000);
        String jobId = (String) create(me, uploadClean(me), "k-" + UUID.randomUUID()).body().get("jobId");

        assertThatThrownBy(() -> jdbc.update("UPDATE players SET coin_balance = -1 WHERE id = ?::uuid", me.id()))
                .hasMessageContaining("ck_player_coin_balance");
        assertThatThrownBy(() -> jdbc.update("""
                INSERT INTO generation_charges (generation_job_id, player_id, charge_seq, amount, debit_transaction_id)
                SELECT generation_job_id, player_id, 1, amount, debit_transaction_id
                  FROM generation_charges WHERE generation_job_id = ?::uuid
                """, jobId)).hasMessageContaining("uq_generation_charge");
        assertThatThrownBy(() -> jdbc.update(
                "UPDATE generation_charges SET status = 'REFUNDED', settled_at = now(), settled_job_status = 'FAILED'"
                        + " WHERE generation_job_id = ?::uuid", jobId))
                .hasMessageContaining("ck_generation_charge_refund");
    }

    // --- 도우미 -------------------------------------------------------------

    private record Player(String session, String id) {
    }

    private record Claimed(String jobId, String lease, Map<String, Object> model, Map<String, Object> thumbnail) {
    }

    private Player newPlayer(long coins) {
        String session = api().newSession();
        String id = (String) api().send("GET", "/api/v1/me", null, session).child("player").get("id");
        jdbc.update("UPDATE players SET coin_balance = ? WHERE id = ?::uuid", coins, id);
        return new Player(session, id);
    }

    private Res create(Player me, String fileId, String key) {
        return com.ssafy.seoulisland.support.GenerationFixtures.submitHeaders(api(), Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))),
                Map.of("Cookie", me.session(), "Idempotency-Key", key));
    }

    @SuppressWarnings("unchecked")
    private Claimed claim(String expectedJobId) {
        Res claimed = worker("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), null);
        assertThat(claimed.status()).isEqualTo(200);
        assertThat(claimed.body().get("jobId")).isEqualTo(expectedJobId);
        Map<String, Object> upload = claimed.child("upload");
        return new Claimed(expectedJobId, (String) claimed.body().get("leaseToken"),
                (Map<String, Object>) upload.get("model"), (Map<String, Object>) upload.get("thumbnail"));
    }

    @SuppressWarnings("unchecked")
    private Res complete(Claimed claimed, byte[] glb) {
        api().uploadTo((String) claimed.model().get("url"), (String) claimed.model().get("method"),
                (Map<String, String>) claimed.model().get("requiredHeaders"), glb);
        return worker("POST", "/internal/v1/generation-jobs/" + claimed.jobId() + "/complete", Map.of(
                "modelFileId", claimed.model().get("fileId"),
                "polygonCount", 1000, "fileSizeBytes", glb.length,
                "widthM", "1.80", "heightM", "1.45", "lengthM", "4.30"), claimed.lease());
    }

    private Res fail(Claimed claimed, boolean retryable) {
        return worker("POST", "/internal/v1/generation-jobs/" + claimed.jobId() + "/fail", Map.of(
                "errorCode", "MODEL_CRASHED", "errorMessage", "테스트 실패", "retryable", retryable),
                claimed.lease());
    }

    private Res worker(String method, String path, Object body, String lease) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("X-Worker-Id", WORKER_ID);
        headers.put("X-Worker-Secret", WORKER_SECRET);
        if (lease != null) {
            headers.put("X-Lease-Token", lease);
        }
        return api().sendWithHeaders(method, path, body, headers);
    }

    private void expireLease(String jobId) {
        jdbc.update("UPDATE generation_jobs SET lease_expires_at = now() - interval '1 minute'"
                + " WHERE id = ?::uuid", jobId);
    }

    private static List<Res> concurrently(List<Callable<Res>> calls) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(calls.size());
        try {
            CountDownLatch start = new CountDownLatch(1);
            List<Future<Res>> futures = new ArrayList<>();
            for (Callable<Res> call : calls) {
                futures.add(pool.submit(() -> {
                    start.await();
                    return call.call();
                }));
            }
            start.countDown();
            List<Res> results = new ArrayList<>();
            for (Future<Res> future : futures) {
                results.add(future.get());
            }
            return results;
        } finally {
            pool.shutdownNow();
        }
    }

    private long balance(Player me) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?::uuid", Long.class, me.id());
    }

    /** 원장을 시간순 "사유:금액" 으로. */
    private List<String> ledger(Player me) {
        return jdbc.queryForList("SELECT reason_type || ':' || amount FROM coin_transactions"
                + " WHERE player_id = ?::uuid ORDER BY created_at, amount", String.class, me.id());
    }

    private long ledgerSum(Player me) {
        return jdbc.queryForObject("SELECT COALESCE(sum(amount), 0) FROM coin_transactions WHERE player_id = ?::uuid",
                Long.class, me.id());
    }

    private int heldCount(Player me) {
        return jdbc.queryForObject("SELECT count(*) FROM generation_charges WHERE player_id = ?::uuid"
                + " AND status = 'HELD'", Integer.class, me.id());
    }

    private int jobCount(Player me) {
        return jdbc.queryForObject("SELECT count(*) FROM generation_jobs WHERE requester_player_id = ?::uuid",
                Integer.class, me.id());
    }

    private int operationCount(Player me) {
        return jdbc.queryForObject("SELECT count(*) FROM business_operations WHERE actor_player_id = ?::uuid",
                Integer.class, me.id());
    }

    private String chargeStatus(String jobId) {
        return jdbc.queryForObject("SELECT status FROM generation_charges WHERE generation_job_id = ?::uuid"
                + " ORDER BY charge_seq DESC LIMIT 1", String.class, jobId);
    }

    private String jobStatus(String jobId) {
        return jdbc.queryForObject("SELECT status FROM generation_jobs WHERE id = ?::uuid", String.class, jobId);
    }

    private String uploadClean(Player me) {
        return uploadClean(me, 50);
    }

    @SuppressWarnings("unchecked")
    private String uploadClean(Player me, int size) {
        byte[] png = png(size, size);
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), me.session());
        api().uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        Res finalized = api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, me.session());
        if (finalized.status() != 200) {
            throw new IllegalStateException("finalize 실패: " + finalized.body());
        }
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
