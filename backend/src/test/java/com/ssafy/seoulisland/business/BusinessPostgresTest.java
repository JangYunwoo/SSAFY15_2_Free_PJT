package com.ssafy.seoulisland.business;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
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
 * 사업 v2 를 끈 서버(BUSINESS_V2_ENABLED=false, 롤백 경로)의 예전 규칙을 지킨다. v2 는 {@link BusinessV2PostgresTest}.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.test.context.TestPropertySource(properties = { "app.story.business.tax-v2=true", "app.story.business.v2=false" })
class BusinessPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired BusinessService business;
    @Autowired NetWorthService netWorth;
    @Autowired TransactionTemplate tx;

    /** 2026-11-02 (월) 정오 KST 부터 한 주씩. */
    private static final Instant WEEK1 = Instant.parse("2026-11-02T03:00:00Z");

    @Test
    void statementRulesAreServerOwnedLegacyTaxBasis() {
        // BUSINESS_TAX_V2=false: 예전 식 — 세금이 이미 받은 매출까지 포함한 세전 이익에 붙는다
        var profit = BusinessSector.FISHERY.settle(5_000, true, 0, false);
        assertThat(profit.bonus()).isEqualTo(1_000);
        assertThat(profit.tax()).isEqualTo((5_000 + 1_000 - 800) / 10);
        assertThat(profit.netProfit()).isEqualTo(5_200 - 520);
        assertThat(profit.coinDelta()).isEqualTo(1_000 - 800 - 520);

        var loss = BusinessSector.AGRI.settle(100, false, 0, false);
        assertThat(loss.bonus()).isZero();
        assertThat(loss.penalty()).isEqualTo(500);
        assertThat(loss.tax()).isZero();
        assertThat(loss.netProfit()).isEqualTo(100 - 800 - 500);

        assertThat(BusinessSector.REAL_ESTATE.settle(0, true, 1_000_000, false).bonus()).isEqualTo(3_000);
        assertThat(BusinessSector.REAL_ESTATE.settle(0, true, 50_000, false).bonus()).isEqualTo(1_000);
    }

    @Test
    void statementRulesTaxOnlyWhatTheBusinessMade() {
        // BUSINESS_TAX_V2=true (13번 4-1, 이 클래스는 켠 채로 확인): 세금 = max(0, 보너스 − 운영비 − 위약금) × 10%, 순이익 = 지갑 증감
        var profit = BusinessSector.FISHERY.settle(5_000, true, 0, true);
        assertThat(profit.revenue()).isEqualTo(5_000);
        assertThat(profit.bonus()).isEqualTo(1_000);
        assertThat(profit.tax()).isEqualTo((1_000 - 800) / 10);
        assertThat(profit.netProfit()).isEqualTo(180).isEqualTo(profit.coinDelta());

        // 매출이 커도 세금은 보너스 상한(2,000) 기준 — 예전 식처럼 매출이 늘면 지갑이 줄지 않는다
        assertThat(BusinessSector.FISHERY.settle(20_000, true, 0, true).coinDelta()).isEqualTo(1_080);
        assertThat(BusinessSector.FISHERY.settle(20_000, true, 0, false).coinDelta()).isEqualTo(-920);

        // 사업이 만든 돈이 0 이하면 세금 0, 장부도 적자 (예전 식은 같은 경우 흑자로 기록됐다)
        var small = BusinessSector.FISHERY.settle(3_000, true, 0, true);
        assertThat(small.tax()).isZero();
        assertThat(small.netProfit()).isEqualTo(600 - 800).isEqualTo(small.coinDelta());
        assertThat(BusinessSector.FISHERY.settle(3_000, true, 0, false).netProfit()).isPositive();

        var loss = BusinessSector.AGRI.settle(100, false, 0, true);
        assertThat(loss.tax()).isZero();
        assertThat(loss.netProfit()).isEqualTo(-800 - 500).isEqualTo(loss.coinDelta());

        var rent = BusinessSector.REAL_ESTATE.settle(0, true, 1_000_000, true);
        assertThat(rent.tax()).isEqualTo((3_000 - 1_000) / 10);
        assertThat(rent.netProfit()).isEqualTo(1_800).isEqualTo(rent.coinDelta());
        for (BusinessSector s : BusinessSector.values())
            for (long revenue : new long[] { 0, 1_500, 4_000, 10_000, 1_000_000 })
                for (boolean met : new boolean[] { true, false }) {
                    var st = s.settle(revenue, met, 200_000, true);
                    assertThat(st.netProfit()).as("%s %d %s", s, revenue, met).isEqualTo(st.coinDelta());
                    assertThat(st.tax()).isNotNegative();
                }
    }

    @Test
    void taxV2SettlesOnBusinessMadeMoneyAndKeepsOldRows() {
        UUID p = player(10_000);
        campaign(p, "ACT4");
        register(p, "FISHERY", "reg", WEEK1);
        // 옛 식으로 이미 저장된 흑자 행 (매출 포함 세전 이익 > 0 · 지갑은 −): 바꾸지 않고 판정에서 그대로 흑자로 센다
        UUID biz = jdbc.queryForObject("SELECT id FROM business_profiles WHERE player_id=? AND status='ACTIVE'", UUID.class, p);
        UUID op = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,'BUSINESS_SETTLE',?,?,'COMMITTED')",
                op, p, "old-" + p, "0".repeat(64));
        jdbc.update("""
                INSERT INTO business_settlements(id,business_id,player_id,sector,week_start,period_start,period_end,sales_count,
                  contract_target,contract_met,inventory,revenue,bonus,operating_cost,penalty,tax,net_profit,coin_delta,balance_after,
                  business_operation_id,created_at)
                VALUES(?,?,?,'FISHERY',?,?,?,12,12,true,0,3000,600,800,0,280,2520,-480,6520,?,?)
                """, UUID.randomUUID(), biz, p, java.sql.Date.valueOf("2026-10-26"), java.sql.Timestamp.from(WEEK1),
                java.sql.Timestamp.from(WEEK1.plusSeconds(1)), op, java.sql.Timestamp.from(WEEK1.plusSeconds(1)));
        assertThat(business.summary(p).profitable()).isOne();

        sales(p, "FISHING", 12, 250, WEEK1.plus(Duration.ofHours(1)));
        var r = settle(p, "s1", WEEK1.plus(Duration.ofHours(2)));
        var st = r.body().get("statement");
        assertThat(st.get("revenue").longValue()).isEqualTo(3_000);
        assertThat(st.get("tax").longValue()).isZero();
        assertThat(st.get("netProfit").longValue()).isEqualTo(-200);
        assertThat(st.get("coinDelta").longValue()).isEqualTo(-200);
        assertThat(r.body().get("profitable").asBoolean()).isFalse();
        assertThat(balance(p)).isEqualTo(7_000 - 200);
        assertThat(jdbc.queryForObject("SELECT net_profit FROM business_settlements WHERE player_id=? AND week_start=?", Long.class, p,
                java.sql.Date.valueOf("2026-11-02"))).isEqualTo(-200);
        assertThat(jdbc.queryForObject("SELECT net_profit FROM business_settlements WHERE player_id=? AND week_start=?", Long.class, p,
                java.sql.Date.valueOf("2026-10-26"))).as("옛 행은 그대로").isEqualTo(2_520);
        assertThat(jdbc.queryForList("SELECT tax_basis FROM business_settlements WHERE player_id=? ORDER BY week_start", String.class, p))
                .containsExactly("GROSS", "MADE");
        // 저장 식과 칸이 맞아야 한다: MADE 행에 예전 식 순이익을 넣으면 DB 가 거절
        assertThatThrownBy(() -> jdbc.update("UPDATE business_settlements SET net_profit=revenue+coin_delta WHERE player_id=? AND tax_basis='MADE'", p))
                .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
        assertThat(business.summary(p).profitable()).isOne();
        assertThat(business.summary(p).settlements()).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT amount FROM coin_transactions WHERE player_id=? AND reason_type='BUSINESS_SETTLEMENT'",
                Long.class, p)).isEqualTo(-200);
    }

    /** BUSINESS_TAX_V2=false 로 띄운 서버: 예전 식 그대로 (롤백 경로). */
    @org.junit.jupiter.api.Nested
    @org.springframework.test.context.TestPropertySource(properties = "app.story.business.tax-v2=false")
    class LegacyTaxFlag {
        @Autowired BusinessService legacy;

        @Test
        void flagOffKeepsOldTaxBasis() {
            UUID p = player(10_000);
            campaign(p, "ACT4");
            tx.execute(s -> legacy.register(p, "FISHERY", "reg-" + p, WEEK1));
            sales(p, "FISHING", 12, 250, WEEK1.plus(Duration.ofHours(1)));
            var r = tx.execute(s -> legacy.settle(p, "s1-" + p, WEEK1.plus(Duration.ofHours(2))));
            var st = r.body().get("statement");
            assertThat(st.get("tax").longValue()).isEqualTo((3_000 + 600 - 800) / 10);
            assertThat(st.get("netProfit").longValue()).isEqualTo(2_800 - 280);
            assertThat(st.get("coinDelta").longValue()).isEqualTo(600 - 800 - 280);
            assertThat(r.body().get("profitable").asBoolean()).isTrue();
            assertThat(balance(p)).isEqualTo(7_000 - 480);
            assertThat(jdbc.queryForObject("SELECT tax_basis FROM business_settlements WHERE player_id=?", String.class, p)).isEqualTo("GROSS");
        }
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
    void v2DisabledKeepsOldRulesAndRefusesV2Actions() {
        UUID p = player(10_000);
        campaign(p, "ACT4");
        register(p, "FISHERY", "reg", WEEK1);
        assertThat(business.v2Enabled()).isFalse();
        assertThatThrownBy(() -> business.upgradeEquipment(p, null, "eq-" + p, WEEK1)).isInstanceOf(ApiProblem.class)
                .extracting(e -> ((ApiProblem) e).code()).isEqualTo("BUSINESS_V2_DISABLED");
        assertThatThrownBy(() -> business.deliver(p, List.of(UUID.randomUUID()), null, "st-" + p, WEEK1)).isInstanceOf(ApiProblem.class)
                .extracting(e -> ((ApiProblem) e).code()).isEqualTo("BUSINESS_V2_DISABLED");
        assertThatThrownBy(() -> business.serveCustomer(p, "참돔", "cu-" + p, WEEK1)).isInstanceOf(ApiProblem.class)
                .extracting(e -> ((ApiProblem) e).code()).isEqualTo("BUSINESS_V2_DISABLED");
        assertThat(tx.execute(s -> business.view(p, WEEK1)).containsKey("operations")).isFalse();
        sales(p, "FISHING", 12, 250, WEEK1.plus(Duration.ofHours(1)));
        settle(p, "s1", WEEK1.plus(Duration.ofHours(2)));
        assertThat(jdbc.queryForObject("SELECT v2 FROM business_settlements WHERE player_id=?", Boolean.class, p)).isFalse();
        assertThat(jdbc.queryForObject("SELECT reputation FROM business_profiles WHERE player_id=?", Integer.class, p)).isEqualTo(30);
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
