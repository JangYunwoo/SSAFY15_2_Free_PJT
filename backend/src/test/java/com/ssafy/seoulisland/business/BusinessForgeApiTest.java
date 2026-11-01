package com.ssafy.seoulisland.business;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 사업 정산 위조 요청 (13번 9-4 · 10장 #7): 실제 서버 · 세션 · CSRF 를 지나서 —
 * 화면이 매출 · 세금 · 지갑 증감 · 등록비를 보내도 무시, 같은 키 재전송 1번, 동시 정산 1번, 잔액 부족 정산 422 (500 아님).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.test.context.TestPropertySource(properties = "app.story.business.tax-v2=true")
class BusinessForgeApiTest {
    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private static final String SETTLE = "/api/v1/me/business/settle";
    private static final String REGISTER = "/api/v1/me/business/register";

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    @Test
    void clientAmountsAreIgnoredAndReplaySettlesOnce() {
        Who u = act4Member(10_000);
        // 등록비 · 잔액을 같이 보내도 서버 등록비 3,000
        Res reg = fx().call(u, "POST", REGISTER, Map.of("sector", "FISHERY", "registrationFee", 1, "coinBalance", 999_999), "reg-" + u.playerId());
        assertThat(reg.status()).as("모르는 칸은 무시 %s", reg.body()).isEqualTo(200);
        assertThat(((Number) reg.body().get("registrationFee")).longValue()).isEqualTo(3_000);
        assertThat(balance(u)).isEqualTo(7_000);

        sales(u, "FISHING", 12, 250); // 매출 3,000 · 계약 달성 → v2: 보너스 600 − 운영비 800 = −200, 세금 0
        Map<String, Object> forged = Map.of("revenue", 1_000_000, "bonus", 2_000, "tax", 0, "coinDelta", 1_000_000, "netProfit", 9_999,
                "playerId", UUID.randomUUID().toString());
        String key = "settle-" + u.playerId();
        Res first = fx().call(u, "POST", SETTLE, forged, key);
        assertThat(first.status()).as("%s", first.body()).isEqualTo(200);
        Map<String, Object> st = first.child("statement");
        assertThat(((Number) st.get("revenue")).longValue()).isEqualTo(3_000);
        assertThat(((Number) st.get("bonus")).longValue()).isEqualTo(600);
        assertThat(((Number) st.get("tax")).longValue()).isZero();
        assertThat(((Number) st.get("coinDelta")).longValue()).isEqualTo(-200);
        assertThat(((Number) st.get("netProfit")).longValue()).isEqualTo(-200);
        assertThat(balance(u)).isEqualTo(6_800);

        // 같은 키 재전송 (본문을 바꿔도) = 저장된 응답, 지갑 · 원장 한 번
        Res replay = fx().call(u, "POST", SETTLE, Map.of("coinDelta", 5_000), key);
        assertThat(replay.status()).isEqualTo(200);
        assertThat(replay.body()).isEqualTo(first.body());
        Res replayNoBody = fx().call(u, "POST", SETTLE, null, key);
        assertThat(replayNoBody.body()).isEqualTo(first.body());
        assertThat(balance(u)).isEqualTo(6_800);
        // 같은 주 다른 키 = 409
        Res again = fx().call(u, "POST", SETTLE, null, "settle-again-" + u.playerId());
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.code()).isEqualTo("BUSINESS_ALREADY_SETTLED");
        assertThat(settlementLedgerRows(u)).isOne();
        assertThat(settlements(u)).isOne();

        // 키 없음 400 · 세션 없음 401
        assertThat(fx().call(u, "POST", SETTLE, null, null).status()).isEqualTo(400);
        assertThat(new ApiClient(port).send("POST", SETTLE, null, null).status()).isIn(401, 403);
        assertThat(balance(u)).isEqualTo(6_800);
    }

    @Test
    void concurrentSettlementsPayOnce() throws Exception {
        Who u = act4Member(10_000);
        assertThat(fx().call(u, "POST", REGISTER, Map.of("sector", "FISHERY"), "reg-" + u.playerId()).status()).isEqualTo(200);
        sales(u, "FISHING", 12, 1_000); // 매출 12,000 → 보너스 2,000(상한) − 800 = 1,200, 세금 120 → +1,080

        // 다른 키 4개 동시 → 1번만 정산, 나머지 409
        List<Integer> distinct = race(4, i -> "race-" + i + "-" + u.playerId(), u);
        assertThat(distinct).filteredOn(s -> s == 200).hasSize(1);
        assertThat(distinct).filteredOn(s -> s == 409).hasSize(3);
        assertThat(balance(u)).isEqualTo(7_000 + 1_080);

        // 다음 사람: 같은 키 4개 동시 → 모두 같은 저장 응답, 지급 1번
        Who v = act4Member(10_000);
        assertThat(fx().call(v, "POST", REGISTER, Map.of("sector", "FISHERY"), "reg-" + v.playerId()).status()).isEqualTo(200);
        sales(v, "FISHING", 12, 1_000);
        List<Integer> same = race(4, i -> "same-" + v.playerId(), v);
        assertThat(same).containsOnly(200);
        assertThat(balance(v)).isEqualTo(7_000 + 1_080);

        assertThat(settlementLedgerRows(u)).isOne();
        assertThat(settlementLedgerRows(v)).isOne();
        assertThat(settlements(u)).isOne();
        assertThat(settlements(v)).isOne();
    }

    @Test
    void negativeSettlementWithoutCoinIs422NotServerError() {
        Who u = act4Member(3_000);
        assertThat(fx().call(u, "POST", REGISTER, Map.of("sector", "FISHERY"), "reg-" + u.playerId()).status()).isEqualTo(200);
        assertThat(balance(u)).isZero();
        // 판매 없음 → 위약금 500 + 운영비 800 = −1,300. 잔액 0 이라 낼 수 없다. 화면이 coinDelta 를 +로 보내도 소용없다
        Res broke = fx().call(u, "POST", SETTLE, Map.of("coinDelta", 1_300), "broke-" + u.playerId());
        assertThat(broke.status()).as("%s", broke.body()).isEqualTo(422);
        assertThat(broke.code()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(((Number) broke.details().get("price")).longValue()).isEqualTo(1_300);
        assertThat(((Number) broke.details().get("coinBalance")).longValue()).isZero();
        assertThat(balance(u)).isZero();
        assertThat(settlements(u)).isZero();
        assertThat(settlementLedgerRows(u)).isZero();

        // 돈을 채우면 같은 주에 정산할 수 있다 (실패한 시도는 정산 기록을 남기지 않음)
        jdbc.update("UPDATE players SET coin_balance=1300 WHERE id=?", u.playerId());
        Res ok = fx().call(u, "POST", SETTLE, null, "paid-" + u.playerId());
        assertThat(ok.status()).as("%s", ok.body()).isEqualTo(200);
        assertThat(balance(u)).isZero();
    }

    // ---------------------------------------------------------------- helpers

    private List<Integer> race(int n, java.util.function.IntFunction<String> key, Who who) throws Exception {
        AdminFixtures f = fx();
        List<Map<String, String>> headers = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            Map<String, String> h = new java.util.HashMap<>(f.headers(who));
            h.put("Idempotency-Key", key.apply(i));
            headers.add(h);
        }
        CountDownLatch go = new CountDownLatch(1);
        List<CompletableFuture<Integer>> calls = new ArrayList<>();
        for (Map<String, String> h : headers)
            calls.add(CompletableFuture.supplyAsync(() -> {
                try {
                    go.await();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                return new ApiClient(port).sendWithHeaders("POST", SETTLE, null, h).status();
            }));
        go.countDown();
        List<Integer> out = new ArrayList<>();
        for (CompletableFuture<Integer> c : calls) out.add(c.get());
        return out;
    }

    private Who act4Member(long coins) {
        Who u = fx().member();
        jdbc.update("UPDATE players SET coin_balance=? WHERE id=?", coins, u.playerId());
        jdbc.update("""
                INSERT INTO main_story_campaign(player_id,act) VALUES (?, 'ACT4')
                ON CONFLICT (player_id) DO UPDATE SET act='ACT4'
                """, u.playerId());
        return u;
    }

    private void sales(Who u, String content, int count, long each) {
        for (int i = 0; i < count; i++)
            jdbc.update("INSERT INTO income_events(player_id,content_key,base_amount,paid_amount,created_at) VALUES (?,?,?,?,now())",
                    u.playerId(), content, each, each);
    }

    private long balance(Who u) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, u.playerId());
    }

    private int settlements(Who u) {
        return jdbc.queryForObject("SELECT count(*) FROM business_settlements WHERE player_id=?", Integer.class, u.playerId());
    }

    private int settlementLedgerRows(Who u) {
        return jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='BUSINESS_SETTLEMENT'",
                Integer.class, u.playerId());
    }
}
