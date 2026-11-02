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
 * 사업 v2 위조 요청 (13번 #8 · 9-4): 실제 서버 · 세션 · CSRF 를 지나서 — 설비 값 · 재고 값 · 평판 · 미션 진행을 화면이 보내도 무시,
 * 남의 생선 납품 거부, 같은 키 재전송 1번, 잔액이 한 번 몫일 때 동시 설비 투자 1번만, 잘못된 수량 400.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.test.context.TestPropertySource(properties = "app.story.business.tax-v2=true")
class BusinessV2ForgeApiTest {
    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private static final String REGISTER = "/api/v1/me/business/register";
    private static final String EQUIPMENT = "/api/v1/me/business/equipment";
    private static final String STOCK = "/api/v1/me/business/stock";
    private static final String CUSTOMER = "/api/v1/me/business/missions/customer";
    private static final String SETTLE = "/api/v1/me/business/settle";

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    @Test
    void equipmentPriceIsServerOwnedReplayOnceAndConcurrentInvestmentsSucceedOnce() throws Exception {
        Who u = act4Member(7_000);
        assertThat(fx().call(u, "POST", REGISTER, Map.of("sector", "FISHERY"), "reg-" + u.playerId()).status()).isEqualTo(200);
        // 잔액 4,000 = Lv2 한 번 몫. 다른 키 4개 동시 (가격 · 단계를 위조) → 한 번만 성공
        List<Integer> statuses = race(4, i -> "eq-" + i + "-" + u.playerId(), u, EQUIPMENT,
                i -> Map.of("level", 2, "price", 1, "investment", 0, "coinBalance", 999_999));
        assertThat(statuses).filteredOn(s -> s == 200).hasSize(1);
        assertThat(statuses).filteredOn(s -> s == 409 || s == 422).hasSize(3);
        assertThat(balance(u)).isZero();
        assertThat(jdbc.queryForObject("SELECT equipment_level FROM business_profiles WHERE player_id=? AND status='ACTIVE'", Integer.class,
                u.playerId())).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='BUSINESS_INVESTMENT'",
                Integer.class, u.playerId())).isOne();

        // 같은 키 재전송 = 저장된 응답 · 돈 한 번
        jdbc.update("UPDATE players SET coin_balance=12000 WHERE id=?", u.playerId());
        Res first = fx().call(u, "POST", EQUIPMENT, Map.of("level", 3, "price", 1), "lv3-" + u.playerId());
        assertThat(first.status()).as("%s", first.body()).isEqualTo(200);
        assertThat(((Number) first.body().get("price")).longValue()).isEqualTo(10_000);
        Res replay = fx().call(u, "POST", EQUIPMENT, Map.of("level", 3, "price", 1), "lv3-" + u.playerId());
        assertThat(replay.body()).isEqualTo(first.body());
        assertThat(balance(u)).isEqualTo(2_000);
        // 같은 키 다른 내용 = 409
        assertThat(fx().call(u, "POST", EQUIPMENT, Map.of("level", 2), "lv3-" + u.playerId()).status()).isEqualTo(409);
    }

    @Test
    void stockValuesAreServerOwnedAndOthersFishRefused() {
        Who u = act4Member(10_000);
        Who other = act4Member(10_000);
        assertThat(fx().call(u, "POST", REGISTER, Map.of("sector", "FISHERY"), "reg-" + u.playerId()).status()).isEqualTo(200);
        UUID mine = fish(u, 120), theirs = fish(other, 120);

        Res stolen = fx().call(u, "POST", STOCK, Map.of("fishIds", List.of(theirs.toString())), "steal-" + u.playerId());
        assertThat(stolen.status()).as("%s", stolen.body()).isEqualTo(409);
        assertThat(stolen.code()).isEqualTo("FISH_NOT_OWNED");
        assertThat(jdbc.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, theirs)).isEqualTo("OWNED");

        // 값 · 수량 · 평판을 같이 보내도 서버 값 (생선 판매가 120)
        Map<String, Object> forged = Map.of("fishIds", List.of(mine.toString()), "unitValue", 99_999, "stockValue", 99_999, "reputation", 100,
                "playerId", other.playerId().toString());
        Res ok = fx().call(u, "POST", STOCK, forged, "stock-" + u.playerId());
        assertThat(ok.status()).as("%s", ok.body()).isEqualTo(200);
        assertThat(((Number) ok.body().get("stockValue")).longValue()).isEqualTo(120);
        Res replay = fx().call(u, "POST", STOCK, forged, "stock-" + u.playerId());
        assertThat(replay.body()).isEqualTo(ok.body());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM business_stock WHERE player_id=?", Integer.class, u.playerId())).isOne();
        // 같은 생선 다른 키 = 409 · 이상한 수량 = 400 · 납품은 돈을 주지 않는다
        assertThat(fx().call(u, "POST", STOCK, Map.of("fishIds", List.of(mine.toString())), "again-" + u.playerId()).status()).isEqualTo(409);
        assertThat(fx().call(u, "POST", STOCK, Map.of("crops", List.of(Map.of("itemCode", "CROP_LETTUCE", "quantity", -5))),
                "neg-" + u.playerId()).status()).isEqualTo(400);
        assertThat(fx().call(u, "POST", STOCK, Map.of("fishIds", List.of(mine.toString(), mine.toString())),
                "dup-" + u.playerId()).status()).isEqualTo(400);
        assertThat(balance(u)).isEqualTo(7_000);

        // 정산 본문의 재고 값 · 평판 · 차익 위조도 무시
        Res settled = fx().call(u, "POST", SETTLE, Map.of("stockValue", 1_000_000, "markup", 1_000_000, "reputation", 100, "salesCap", 999),
                "settle-" + u.playerId());
        assertThat(settled.status()).as("%s", settled.body()).isEqualTo(200);
        Map<String, Object> st = settled.child("statement");
        assertThat(((Number) st.get("stockValue")).longValue()).isEqualTo(120);
        assertThat(((Number) st.get("markup")).longValue()).isEqualTo(36);
        assertThat(((Number) settled.body().get("reputation")).intValue()).isLessThanOrEqualTo(45);
    }

    @Test
    void customerMissionProgressIsServerJudged() {
        Who u = act4Member(10_000);
        Res reg = fx().call(u, "POST", REGISTER, Map.of("sector", "AGRI"), "reg-" + u.playerId());
        assertThat(reg.status()).isEqualTo(200);
        Res view = fx().call(u, "GET", "/api/v1/me/business", null, null);
        Map<String, Object> ops = view.child("operations");
        @SuppressWarnings("unchecked")
        var missions = (List<Map<String, Object>>) ops.get("missions");
        @SuppressWarnings("unchecked")
        var order = (Map<String, Object>) ops.get("customerOrder");
        assertThat(order).containsKeys("hint", "options").doesNotContainKey("answer");
        boolean hasCustomer = missions.stream().anyMatch(m -> "CUSTOMER".equals(m.get("code")));
        // 진행 · 완료를 본문으로 보내도 안 된다: 틀린 답은 틀림, 미션이 없는 주는 409
        Res wrong = fx().call(u, "POST", CUSTOMER, Map.of("choice", "없는 보기", "progress", 1, "done", true), "cu-" + u.playerId());
        if (hasCustomer) {
            assertThat(wrong.status()).as("%s", wrong.body()).isEqualTo(200);
            assertThat(wrong.body().get("correct")).isEqualTo(false);
        } else {
            assertThat(wrong.status()).isEqualTo(409);
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM business_missions m JOIN business_profiles p ON p.id=m.business_id WHERE p.player_id=? AND m.done_at IS NOT NULL",
                Integer.class, u.playerId())).isZero();
        assertThat(fx().call(u, "POST", CUSTOMER, Map.of("choice", ""), "cu-empty-" + u.playerId()).status()).isEqualTo(400);
    }

    // ---------------------------------------------------------------- helpers

    private List<Integer> race(int n, java.util.function.IntFunction<String> key, Who who, String path,
            java.util.function.IntFunction<Object> body) throws Exception {
        AdminFixtures f = fx();
        List<Map<String, String>> headers = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            Map<String, String> h = new java.util.HashMap<>(f.headers(who));
            h.put("Idempotency-Key", key.apply(i));
            headers.add(h);
        }
        CountDownLatch go = new CountDownLatch(1);
        List<CompletableFuture<Integer>> calls = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            Map<String, String> h = headers.get(i);
            Object b = body.apply(i);
            calls.add(CompletableFuture.supplyAsync(() -> {
                try {
                    go.await();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                return new ApiClient(port).sendWithHeaders("POST", path, b, h).status();
            }));
        }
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

    private UUID fish(Who u, long price) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,status,caught_at,sale_price) VALUES (?,?,'SEA_BREAM',40,'OWNED',now(),?)",
                id, u.playerId(), price);
        return id;
    }

    private long balance(Who u) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, u.playerId());
    }
}
