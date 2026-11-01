package com.ssafy.seoulisland.admin.campaign;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

/**
 * 9번 2-c 보강: 캠페인 실행 확인 토큰 (F5) · 끊긴 뒤 이어 하기 · 두 관리자 동시 이어 하기 (SKIP LOCKED + 1인당 키).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class CampaignConfirmTokenTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    CampaignService service;

    @Autowired
    CampaignConfirmToken tokens;

    @AfterEach
    void resetHook() {
        service.beforePay = player -> { };
    }

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    private long count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }

    private void visited(Who who) {
        jdbc.update("""
                INSERT INTO play_sessions (id, instance_id, player_id, started_at, last_seen_at, ended_at, end_reason)
                VALUES (?, ?, ?, now() - interval '10 minutes', now() - interval '1 minute', now() - interval '1 minute', 'CLOSE')
                """, UUID.randomUUID(), UUID.randomUUID(), who.playerId());
    }

    private List<Who> members(int n) {
        List<Who> out = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            Who m = fx().member();
            visited(m);
            out.add(m);
        }
        return out;
    }

    private String create(Who admin, long amount) {
        Res res = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns", Map.of("title", "토큰 테스트", "amount", amount,
                "target", "ACTIVE_SINCE", "days", 1, "reason", "확인 토큰 테스트"));
        assertThat(res.status()).as(String.valueOf(res.body())).isEqualTo(200);
        return String.valueOf(res.body().get("id"));
    }

    private Res preview(Who admin, String id) {
        Res p = fx().call(admin, "POST", "/api/v1/admin/reward-campaigns/" + id + "/preview", null);
        assertThat(p.status()).isEqualTo(200);
        return p;
    }

    private static long n(Res preview) {
        return ((Number) preview.body().get("count")).longValue();
    }

    private static String token(Res preview) {
        return String.valueOf(preview.body().get("confirmToken"));
    }

    private Res run(Who admin, String id, Object body) {
        return fx().call(admin, "POST", "/api/v1/admin/reward-campaigns/" + id + "/run", body);
    }

    /** 0명 지급 · 명단 고정 안 됨 · DRAFT 그대로 · 감사 CAMPAIGN_RUN 없음 */
    private void untouched(String id) {
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE reason_id = ?::uuid", id)).isZero();
        assertThat(count("SELECT count(*) FROM campaign_recipients WHERE campaign_id = ?::uuid", id)).isZero();
        assertThat(jdbc.queryForObject("SELECT status FROM reward_campaigns WHERE id = ?::uuid", String.class, id)).isEqualTo("DRAFT");
        assertThat(count("SELECT count(*) FROM admin_actions WHERE action = 'CAMPAIGN_RUN' AND target_id = ?", id)).isZero();
    }

    private static void rejected(Res res, String what) {
        assertThat(res.status()).as(what + " " + res.body()).isEqualTo(409);
        assertThat(res.code()).as(what).isEqualTo("CONFIRM_TOKEN_INVALID");
    }

    /** 명단의 PAID 는 모두 코인 줄 정확히 1개, PENDING 0, 코인 줄 수 = PAID 수 */
    private void paidOnceEach(String id) {
        assertThat(count("SELECT count(*) FROM campaign_recipients WHERE campaign_id = ?::uuid AND status = 'PENDING'", id)).isZero();
        assertThat(count("""
                SELECT count(*) FROM campaign_recipients r
                 WHERE r.campaign_id = ?::uuid AND r.status = 'PAID'
                   AND (SELECT count(*) FROM coin_transactions t WHERE t.player_id = r.player_id AND t.reason_id = r.campaign_id) <> 1
                """, id)).as("두 번 받은 사람 · 표시만 PAID 인 사람 0").isZero();
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE reason_id = ?::uuid", id))
                .isEqualTo(count("SELECT count(*) FROM campaign_recipients WHERE campaign_id = ?::uuid AND status = 'PAID'", id));
    }

    @Test
    @DisplayName("F5: 토큰 없음 · 엉터리 · 다른 캠페인 · 다른 관리자(본문 실행자 id 끼움) · 인원 조작 · 만료 · 금액 바뀜 → 409 CONFIRM_TOKEN_INVALID, 0명 지급")
    void 위조_토큰() {
        Who admin = fx().admin();
        Who other = fx().admin();
        members(2);
        String id = create(admin, 120);
        String sibling = create(admin, 120);
        Res p = preview(admin, id);
        long count = n(p);
        assertThat(p.body().get("expiresAt")).isNotNull();
        assertThat(Instant.parse(String.valueOf(p.body().get("expiresAt"))))
                .isBetween(Instant.now().plusSeconds(9 * 60), Instant.now().plusSeconds(11 * 60));

        rejected(run(admin, id, Map.of("expectedCount", count)), "토큰 없음");
        rejected(run(admin, id, Map.of()), "본문 비어 있음");
        rejected(run(admin, id, Map.of("confirmToken", token(p))), "인원 없음");
        rejected(run(admin, id, Map.of("expectedCount", count, "confirmToken", "abc")), "엉터리");
        rejected(run(admin, id, Map.of("expectedCount", count, "confirmToken", "99999999999.AAAA")), "엉터리 서명");
        rejected(run(admin, id, Map.of("expectedCount", count + 1, "confirmToken", token(p))), "인원 조작");

        // 다른 캠페인의 토큰 (인원 · 금액이 같아도 캠페인 id 가 다르면 안 됨)
        Res ps = preview(admin, sibling);
        assertThat(n(ps)).isEqualTo(count);
        rejected(run(admin, id, Map.of("expectedCount", count, "confirmToken", token(ps))), "다른 캠페인");

        // 다른 관리자가 받은 토큰 + 본문에 실행자 id 를 그 관리자로 끼움 → 세션 기준이라 무시
        Map<String, Object> forged = new HashMap<>();
        forged.put("expectedCount", count);
        forged.put("confirmToken", token(p));
        forged.put("adminPlayerId", admin.playerId().toString());
        rejected(run(other, id, forged), "다른 관리자");

        // 만료 (같은 비밀로 지난 시각을 넣어 만든 토큰)
        String expired = tokens.issue(UUID.fromString(id), 120, count, admin.playerId(), Instant.now().minusSeconds(1)).token();
        rejected(run(admin, id, Map.of("expectedCount", count, "confirmToken", expired)), "만료");
        untouched(id);

        // 미리보기 뒤 금액이 바뀌면 옛 토큰은 안 됨
        jdbc.update("UPDATE reward_campaigns SET amount = 130 WHERE id = ?::uuid", id);
        rejected(run(admin, id, Map.of("expectedCount", count, "confirmToken", token(p))), "금액 바뀜");
        untouched(id);

        // 바뀐 금액으로 다시 미리보기한 토큰은 된다
        Res fresh = preview(admin, id);
        Res ok = run(admin, id, Map.of("expectedCount", n(fresh), "confirmToken", token(fresh)));
        assertThat(ok.status()).as(String.valueOf(ok.body())).isEqualTo(200);
        assertThat(ok.body().get("status")).isEqualTo("DONE");
        assertThat(count("SELECT coalesce(sum(amount), 0) FROM coin_transactions WHERE reason_id = ?::uuid", id))
                .isEqualTo(130L * ((Number) ok.body().get("paid")).longValue());
        // 끝난 캠페인에 같은 토큰 재전송 → 끝났음
        assertThat(run(admin, id, Map.of("expectedCount", n(fresh), "confirmToken", token(fresh))).code()).isEqualTo("CAMPAIGN_FINISHED");
        jdbc.update("UPDATE reward_campaigns SET status = 'CANCELLED' WHERE id = ?::uuid", sibling);
    }

    @Test
    @DisplayName("정상 토큰 → 고정 명단 전원 1회 지급 · 응답 progress {paid, skipped, pending, failed}")
    void 정상_토큰() {
        Who admin = fx().admin();
        List<Who> mine = members(3);
        String id = create(admin, 70);
        Res p = preview(admin, id);
        Res ok = run(admin, id, Map.of("expectedCount", n(p), "confirmToken", token(p)));
        assertThat(ok.status()).as(String.valueOf(ok.body())).isEqualTo(200);
        assertThat(ok.body().get("status")).isEqualTo("DONE");
        assertThat(ok.body().get("resumed")).isEqualTo(false);
        @SuppressWarnings("unchecked")
        Map<String, Object> progress = (Map<String, Object>) ok.body().get("progress");
        assertThat(progress).containsKeys("paid", "skipped", "pending", "failed");
        assertThat(((Number) progress.get("pending")).intValue()).isZero();
        assertThat(((Number) progress.get("failed")).intValue()).isZero();
        assertThat(((Number) progress.get("paid")).longValue() + ((Number) progress.get("skipped")).longValue()).isEqualTo(n(p));
        for (Who m : mine) {
            assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id = ? AND reason_id = ?::uuid", m.playerId(), id))
                    .isEqualTo(1);
        }
        paidOnceEach(id);
    }

    @Test
    @DisplayName("지급 중 첫 N명 뒤 끊김 → RUNNING · 다시 run(토큰 없이) → 남은 사람만, 총 지급 = 명단 수")
    void 끊긴_뒤_이어_하기() {
        Who admin = fx().admin();
        members(4);
        String id = create(admin, 40);
        Res p = preview(admin, id);
        int firstN = 2;
        AtomicInteger calls = new AtomicInteger();
        service.beforePay = player -> {
            if (calls.incrementAndGet() > firstN) {
                throw new IllegalStateException("주입한 장애");
            }
        };
        Res broken = run(admin, id, Map.of("expectedCount", n(p), "confirmToken", token(p)));
        assertThat(broken.status()).as(String.valueOf(broken.body())).isEqualTo(200);
        assertThat(broken.body().get("status")).isEqualTo("RUNNING");
        long recipients = count("SELECT count(*) FROM campaign_recipients WHERE campaign_id = ?::uuid", id);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE reason_id = ?::uuid", id)).isEqualTo(firstN);
        @SuppressWarnings("unchecked")
        Map<String, Object> progress = (Map<String, Object>) broken.body().get("progress");
        assertThat(((Number) progress.get("paid")).longValue()).isEqualTo(firstN);
        assertThat(((Number) progress.get("pending")).longValue()).isEqualTo(recipients - firstN);
        assertThat(((Number) progress.get("failed")).longValue()).isEqualTo(recipients - firstN);

        service.beforePay = player -> { };
        Res again = run(admin, id, Map.of());
        assertThat(again.status()).as(String.valueOf(again.body())).isEqualTo(200);
        assertThat(again.body().get("resumed")).isEqualTo(true);
        assertThat(again.body().get("status")).isEqualTo("DONE");
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE reason_id = ?::uuid", id))
                .as("총 지급 = 명단 수 (건너뜀 없을 때)")
                .isEqualTo(count("SELECT count(*) FROM campaign_recipients WHERE campaign_id = ?::uuid AND status = 'PAID'", id));
        assertThat(count("SELECT count(*) FROM campaign_recipients WHERE campaign_id = ?::uuid AND status IN ('PAID', 'SKIPPED')", id))
                .isEqualTo(recipients);
        paidOnceEach(id);
    }

    @Test
    @DisplayName("두 관리자가 RUNNING 캠페인을 동시에 이어 하기 → 중복 지급 0, 전원 1회")
    void 두_관리자_동시_이어_하기() throws Exception {
        Who a = fx().admin();
        Who b = fx().admin();
        members(6);
        String id = create(a, 30);
        Res p = preview(a, id);
        // 명단만 고정되고 한 명도 못 준 채 멈춘 상태를 만든다
        service.beforePay = player -> { throw new IllegalStateException("주입한 장애"); };
        Res stalled = run(a, id, Map.of("expectedCount", n(p), "confirmToken", token(p)));
        assertThat(stalled.body().get("status")).isEqualTo("RUNNING");
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE reason_id = ?::uuid", id)).isZero();
        long recipients = count("SELECT count(*) FROM campaign_recipients WHERE campaign_id = ?::uuid", id);

        // 지급마다 조금 쉬어서 두 실행이 겹치게
        service.beforePay = player -> {
            try {
                Thread.sleep(25);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        };
        String path = "/api/v1/admin/reward-campaigns/" + id + "/run";
        Map<String, String> ha = fx().headers(a);
        Map<String, String> hb = fx().headers(b);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        List<Res> results = new ArrayList<>();
        try {
            List<Callable<Res>> jobs = List.of(
                    () -> { ready.countDown(); go.await(); return new ApiClient(port).sendWithHeaders("POST", path, Map.of(), ha); },
                    () -> { ready.countDown(); go.await(); return new ApiClient(port).sendWithHeaders("POST", path, Map.of(), hb); });
            List<Future<Res>> futures = new ArrayList<>();
            for (Callable<Res> j : jobs) {
                futures.add(pool.submit(j));
            }
            assertThat(ready.await(10, TimeUnit.SECONDS)).isTrue();
            go.countDown();
            for (Future<Res> f : futures) {
                results.add(f.get(60, TimeUnit.SECONDS));
            }
        } finally {
            pool.shutdownNow();
        }
        for (Res r : results) {
            assertThat(r.status()).as(String.valueOf(r.body())).isEqualTo(200);
            assertThat(r.body().get("resumed")).isEqualTo(true);
        }
        assertThat(jdbc.queryForObject("SELECT status FROM reward_campaigns WHERE id = ?::uuid", String.class, id)).isEqualTo("DONE");
        assertThat(count("SELECT count(*) FROM campaign_recipients WHERE campaign_id = ?::uuid AND status IN ('PAID', 'SKIPPED')", id))
                .isEqualTo(recipients);
        paidOnceEach(id);
        assertThat(count("SELECT count(*) FROM admin_actions WHERE action = 'CAMPAIGN_DONE' AND target_id = ?", id)).isEqualTo(1);
    }
}
