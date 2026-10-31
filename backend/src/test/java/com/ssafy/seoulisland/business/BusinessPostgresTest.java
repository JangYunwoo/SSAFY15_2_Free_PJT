package com.ssafy.seoulisland.business;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.economy.NetWorthService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 2번작업 7단계 4막 사업: 등록 · 주간 정산(흑자 · 적자) · 멱등 · 업종 변경 시 이력 분리 · 3회 정산 후 5막 전환 · 순자산 반영.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class BusinessPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired BusinessService business;
    @Autowired NetWorthService netWorth;
    @Autowired TransactionTemplate tx;

    /** 2026-11-02 (월) 정오 KST 부터 한 주씩. */
    private static final Instant WEEK1 = Instant.parse("2026-11-02T03:00:00Z");

    @Test
    void statementRulesAreServerOwned() {
        var profit = BusinessSector.FISHERY.settle(5_000, true, 0);
        assertThat(profit.bonus()).isEqualTo(1_000);
        assertThat(profit.tax()).isEqualTo((5_000 + 1_000 - 800) / 10);
        assertThat(profit.netProfit()).isEqualTo(5_200 - 520);
        assertThat(profit.coinDelta()).isEqualTo(1_000 - 800 - 520);

        var loss = BusinessSector.AGRI.settle(100, false, 0);
        assertThat(loss.bonus()).isZero();
        assertThat(loss.penalty()).isEqualTo(500);
        assertThat(loss.tax()).isZero();
        assertThat(loss.netProfit()).isEqualTo(100 - 800 - 500);

        assertThat(BusinessSector.REAL_ESTATE.settle(0, true, 1_000_000).bonus()).isEqualTo(3_000);
        assertThat(BusinessSector.REAL_ESTATE.settle(0, true, 50_000).bonus()).isEqualTo(1_000);
    }

    @Test
    void registrationNeedsAct4AndChargesServerFee() {
        UUID p = player(10_000);
        assertThatThrownBy(() -> register(p, "FISHERY", "r0", WEEK1)).isInstanceOf(ApiProblem.class).hasMessageContaining("4막");

        campaign(p, "ACT4");
        var first = register(p, "FISHERY", "r1", WEEK1);
        assertThat(first.body().get("registrationFee").longValue()).isEqualTo(3_000);
        assertThat(balance(p)).isEqualTo(7_000);
        // 같은 키 재전송 = 저장된 응답, 두 번 빼지 않는다
        assertThat(register(p, "FISHERY", "r1", WEEK1).body().get("businessId").asString()).isEqualTo(first.body().get("businessId").asString());
        assertThat(balance(p)).isEqualTo(7_000);
        assertThatThrownBy(() -> register(p, "FISHERY", "r2", WEEK1)).isInstanceOf(ApiProblem.class).hasMessageContaining("이미");
        assertThat(netWorth.of(p).extra().get("business")).isEqualTo(3_000);
        assertThatThrownBy(() -> register(player(100), "AGRI", "poor", WEEK1)).isInstanceOf(ApiProblem.class);
    }

    @Test
    void threeWeeklySettlementsWithTwoProfitsMoveToAct5AndLossesKeepBusiness() {
        UUID p = player(20_000);
        campaign(p, "ACT4");
        register(p, "FISHERY", "reg", WEEK1);

        // 1주차: 계약 12건 · 매출 6,000 → 흑자
        sales(p, "FISHING", 12, 500, WEEK1.plus(Duration.ofHours(1)));
        sales(p, "KART", 5, 900, WEEK1.plus(Duration.ofHours(1))); // 다른 업종 매출은 안 셈
        var w1 = settle(p, "s1", WEEK1.plus(Duration.ofHours(2)));
        assertThat(w1.body().get("contractMet").asBoolean()).isTrue();
        assertThat(w1.body().get("statement").get("revenue").longValue()).isEqualTo(6_000);
        assertThat(w1.body().get("profitable").asBoolean()).isTrue();
        long afterW1 = balance(p);
        // 같은 키 재전송 = 저장된 응답, 같은 주 다른 키 = 409
        settle(p, "s1", WEEK1.plus(Duration.ofHours(2)));
        assertThat(balance(p)).isEqualTo(afterW1);
        assertThatThrownBy(() -> settle(p, "s1b", WEEK1.plus(Duration.ofHours(3)))).isInstanceOf(ApiProblem.class).hasMessageContaining("이번 주");

        // 2주차: 판매 부족 → 적자 · 위약금. 사업은 남는다
        Instant w2 = WEEK1.plus(Duration.ofDays(7));
        sales(p, "FISHING", 2, 100, w2);
        var loss = settle(p, "s2", w2.plus(Duration.ofHours(1)));
        assertThat(loss.body().get("profitable").asBoolean()).isFalse();
        assertThat(loss.body().get("statement").get("penalty").longValue()).isEqualTo(500);
        assertThat(business.summary(p).settlements()).isEqualTo(2);
        assertThat(act(p)).isEqualTo("ACT4");

        // 3주차: 회복 → 흑자. 3회 · 흑자 2회 → 5막
        Instant w3 = WEEK1.plus(Duration.ofDays(14));
        sales(p, "FISHING", 12, 400, w3);
        var w3r = settle(p, "s3", w3.plus(Duration.ofHours(1)));
        assertThat(w3r.body().get("actAdvanced").asBoolean()).isTrue();
        assertThat(act(p)).isEqualTo("ACT5");
        var summary = business.summary(p);
        assertThat(summary.storyGoalMet()).isTrue();
        assertThat(summary.profitable()).isEqualTo(2);
        assertThat(summary.cumulativeNetProfit()).isEqualTo(jdbc.queryForObject(
                "SELECT SUM(net_profit) FROM business_settlements WHERE player_id=?", Long.class, p));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='BUSINESS_SETTLEMENT'",
                Integer.class, p)).isEqualTo(3);
    }

    @Test
    void switchingSectorKeepsHistorySeparate() {
        UUID p = player(30_000);
        campaign(p, "ACT4");
        register(p, "FISHERY", "a", WEEK1);
        sales(p, "FISHING", 12, 500, WEEK1.plus(Duration.ofHours(1)));
        settle(p, "a1", WEEK1.plus(Duration.ofHours(2)));
        Instant w2 = WEEK1.plus(Duration.ofDays(7));
        sales(p, "FISHING", 12, 500, w2);
        settle(p, "a2", w2.plus(Duration.ofHours(1)));
        assertThat(business.summary(p).settlements()).isEqualTo(2);

        var switched = register(p, "MOTORSPORT", "b", w2.plus(Duration.ofHours(2)));
        assertThat(switched.body().get("switchedFrom").asString()).isEqualTo("FISHERY");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM business_profiles WHERE player_id=? AND status='CLOSED'", Integer.class, p)).isOne();
        // 새 업종은 0회부터 — 이전 이력과 합치지 않는다
        assertThat(business.summary(p).settlements()).isZero();
        assertThat(business.summary(p).sector()).isEqualTo("MOTORSPORT");
        Instant w3 = WEEK1.plus(Duration.ofDays(14));
        sales(p, "RACING", 8, 900, w3);
        settle(p, "b1", w3.plus(Duration.ofHours(1)));
        assertThat(business.summary(p).settlements()).isOne();
        assertThat(act(p)).isEqualTo("ACT4");
        assertThat(netWorth.of(p).extra().get("business")).isEqualTo(5_000);
    }

    @Test
    void settlementNeedsBusinessAndEnoughCoinForCosts() {
        UUID p = player(3_000);
        campaign(p, "ACT4");
        assertThatThrownBy(() -> settle(p, "none", WEEK1)).isInstanceOf(ApiProblem.class).hasMessageContaining("사업이 없어요");
        register(p, "FISHERY", "reg", WEEK1); // 잔액 0
        assertThatThrownBy(() -> settle(p, "broke", WEEK1.plus(Duration.ofHours(1)))).isInstanceOf(ApiProblem.class)
                .hasMessageContaining("모자랍니다");
        assertThat(business.summary(p).settlements()).isZero();
    }

    // ---------------------------------------------------------------- helpers

    private BusinessOperations.Result register(UUID p, String sector, String key, Instant now) {
        return tx.execute(s -> business.register(p, sector, key + "-" + p.toString().substring(0, 8), now));
    }

    private BusinessOperations.Result settle(UUID p, String key, Instant now) {
        return tx.execute(s -> business.settle(p, key + "-" + p.toString().substring(0, 8), now));
    }

    private UUID player(long coins) {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,?)", id, account, "s7" + id.toString().substring(0, 8), coins);
        return id;
    }

    private void campaign(UUID p, String act) {
        jdbc.update("INSERT INTO main_story_campaign(player_id,act) VALUES (?,?)", p, act);
    }

    private String act(UUID p) {
        return jdbc.queryForObject("SELECT act FROM main_story_campaign WHERE player_id=?", String.class, p);
    }

    private void sales(UUID p, String content, int count, long each, Instant at) {
        for (int i = 0; i < count; i++)
            jdbc.update("INSERT INTO income_events(player_id,content_key,base_amount,paid_amount,created_at) VALUES (?,?,?,?,?)",
                    p, content, each, each, java.sql.Timestamp.from(at.plusSeconds(i)));
    }

    private long balance(UUID p) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, p);
    }
}
