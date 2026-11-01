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
 * 홍보 전단 인쇄 (13번 5장 · 10장 #9, 9-4 위조 요청): 화면이 가격 · 평판을 보내도 서버 값(100냥 · +2),
 * 같은 키 재전송 1번, 주 3번 상한, 잔액 한 번 몫일 때 동시 인쇄 1번 + 422, 평판 최고면 409 (돈 안 나감), 남의 사업 없음 409.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.test.context.TestPropertySource(properties = "app.story.business.tax-v2=true")
class BusinessFlyerForgeApiTest {
    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private static final String REGISTER = "/api/v1/me/business/register";
    private static final String FLYER = "/api/v1/me/business/flyer";

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    @Test
    void flyerPriceAndReputationAreServerOwnedReplayOnceAndWeeklyLimit() {
        Who u = businessOwner(1_000);
        int rep0 = reputation(u);
        Res first = fx().call(u, "POST", FLYER, Map.of("price", 1, "reputation", 100, "playerId", UUID.randomUUID().toString()), "fl-1-" + u.playerId());
        assertThat(first.status()).as("%s", first.body()).isEqualTo(200);
        assertThat(((Number) first.body().get("price")).longValue()).isEqualTo(100);
        assertThat(((Number) first.body().get("reputation")).intValue()).isEqualTo(rep0 + 2);
        assertThat(balance(u)).isEqualTo(900);
        Res replay = fx().call(u, "POST", FLYER, null, "fl-1-" + u.playerId());
        assertThat(replay.body()).isEqualTo(first.body());
        assertThat(balance(u)).isEqualTo(900);
        assertThat(reputation(u)).isEqualTo(rep0 + 2);
        assertThat(fx().call(u, "POST", FLYER, null, "fl-2-" + u.playerId()).status()).isEqualTo(200);
        assertThat(fx().call(u, "POST", FLYER, null, "fl-3-" + u.playerId()).status()).isEqualTo(200);
        Res fourth = fx().call(u, "POST", FLYER, null, "fl-4-" + u.playerId());
        assertThat(fourth.status()).isEqualTo(409);
        assertThat(fourth.code()).isEqualTo("BUSINESS_FLYER_WEEKLY_LIMIT");
        assertThat(balance(u)).isEqualTo(700);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='BUSINESS_PROMOTION'",
                Integer.class, u.playerId())).isEqualTo(3);
    }

    @Test
    void concurrentPrintsWithBalanceForOneSucceedOnceAndMaxReputationCostsNothing() throws Exception {
        Who u = businessOwner(150);
        List<Integer> statuses = new ArrayList<>();
        CountDownLatch go = new CountDownLatch(1);
        List<CompletableFuture<Res>> calls = new ArrayList<>();
        for (int i = 0; i < 2; i++) {
            String k = "fl-c" + i + "-" + u.playerId();
            calls.add(CompletableFuture.supplyAsync(() -> {
                try { go.await(); } catch (InterruptedException e) { throw new IllegalStateException(e); }
                return fx().call(u, "POST", FLYER, null, k);
            }));
        }
        go.countDown();
        for (var c : calls) statuses.add(c.get().status());
        assertThat(statuses).containsExactlyInAnyOrder(200, 422);
        assertThat(balance(u)).isEqualTo(50);

        jdbc.update("UPDATE business_profiles SET reputation=100 WHERE player_id=? AND status='ACTIVE'", u.playerId());
        jdbc.update("UPDATE players SET coin_balance=1000 WHERE id=?", u.playerId());
        Res max = fx().call(u, "POST", FLYER, null, "fl-max-" + u.playerId());
        assertThat(max.status()).isEqualTo(409);
        assertThat(max.code()).isEqualTo("BUSINESS_REPUTATION_MAX");
        assertThat(balance(u)).isEqualTo(1_000);

        Who none = fx().member();
        jdbc.update("UPDATE players SET coin_balance=1000 WHERE id=?", none.playerId());
        assertThat(fx().call(none, "POST", FLYER, null, "fl-none-" + none.playerId()).status()).isEqualTo(409);
        assertThat(balance(none)).isEqualTo(1_000);
    }

    private Who businessOwner(long coinsAfterRegister) {
        Who u = fx().member();
        jdbc.update("UPDATE players SET coin_balance=3000 WHERE id=?", u.playerId());
        jdbc.update("""
                INSERT INTO main_story_campaign(player_id,act) VALUES (?, 'ACT4')
                ON CONFLICT (player_id) DO UPDATE SET act='ACT4'
                """, u.playerId());
        Res reg = fx().call(u, "POST", REGISTER, Map.of("sector", "FISHERY"), "reg-" + u.playerId());
        assertThat(reg.status()).as("%s", reg.body()).isEqualTo(200);
        jdbc.update("UPDATE players SET coin_balance=? WHERE id=?", coinsAfterRegister, u.playerId());
        return u;
    }

    private int reputation(Who u) {
        return jdbc.queryForObject("SELECT reputation FROM business_profiles WHERE player_id=? AND status='ACTIVE'", Integer.class, u.playerId());
    }

    private long balance(Who u) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, u.playerId());
    }
}
