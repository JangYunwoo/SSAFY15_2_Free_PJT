package com.ssafy.seoulisland.business;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.economy.NetWorthService;
import com.ssafy.seoulisland.farm.FarmInventory;
import com.ssafy.seoulisland.farm.FarmService;
import com.ssafy.seoulisland.fishing.FishingMarketService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 13번 #8 사업 v2 (기본 설정 = BUSINESS_V2_ENABLED 켜짐 · BUSINESS_TAX_V2 켜짐): 판매 상한 · 수익 상한 · 재고 값 하락 · 미션 · 평판,
 * 9-4 복제(납품 vs 시장 판매 동시 → 하나만 · 마켓에서 들어온 작물 납품 거부 · 같은 생선 두 번 거부), 동시 설비 투자, 4-3 방치형 무한 수익 차단.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class BusinessV2PostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired BusinessService business;
    @Autowired FishingMarketService fishing;
    @Autowired FarmService farm;
    @Autowired FarmInventory farmInventory;
    @Autowired NetWorthService netWorth;
    @Autowired TransactionTemplate tx;
    @MockitoBean Island island;

    /** 2026-11-02 (월) 정오 KST. */
    private static final Instant WEEK1 = Instant.parse("2026-11-02T03:00:00Z");

    @Test
    void v2RulesAreServerNumbers() {
        assertThat(BusinessV2Rules.salesCap(1, 30, 10_000, true)).isEqualTo(16);
        assertThat(BusinessV2Rules.salesCap(2, 60, 10_000, true)).isEqualTo(33);
        assertThat(BusinessV2Rules.salesCap(3, 100, 10_000, true)).isEqualTo(60);
        assertThat(BusinessV2Rules.salesCap(1, 30, BusinessV2Rules.STALL_BPS, true)).isEqualTo(8);
        assertThat(BusinessV2Rules.salesCap(1, 30, BusinessV2Rules.STALL_BPS, false)).isEqualTo(4);
        // 범위 밖 값은 잘라서 계산 (음수 · 넘침 없음)
        assertThat(BusinessV2Rules.salesCap(99, 999, 10_000, true)).isEqualTo(60);
        assertThat(BusinessV2Rules.salesCap(-5, -50, -1, true)).isZero();

        assertThat(BusinessV2Rules.unitValueAt(100, WEEK1, WEEK1.plus(Duration.ofDays(6)))).isEqualTo(100);
        assertThat(BusinessV2Rules.unitValueAt(100, WEEK1, WEEK1.plus(Duration.ofDays(7)))).isEqualTo(50);
        assertThat(BusinessV2Rules.unitValueAt(100, WEEK1, WEEK1.plus(Duration.ofDays(14)))).isZero();

        // 수익 상한 (정할 것 #5): Lv1 1,500 · Lv3 3,500. 지갑 = 재고 원가 + 상한까지의 순이익
        var lv1 = BusinessV2Rules.settle(BusinessSector.FISHERY, 20_000, true, 0, true, 60, 30_000, 9_000, 1, 60);
        assertThat(lv1.bonus()).isEqualTo(2_000);
        assertThat(lv1.packagingCost()).isEqualTo(120);
        assertThat(lv1.tax()).isEqualTo((2_000 + 9_000 - 800 - 120) / 10);
        assertThat(lv1.netProfit()).isEqualTo(1_500);
        assertThat(lv1.coinDelta()).isEqualTo(30_000 + 1_500);
        assertThat(lv1.profitCapCut()).isEqualTo(10_080 - 1_008 - 1_500);
        assertThat(BusinessV2Rules.settle(BusinessSector.FISHERY, 20_000, true, 0, true, 60, 30_000, 9_000, 3, 60).netProfit()).isEqualTo(3_500);
        // 예전 세금 식(GROSS)도 같은 식 위에서: 순이익 = 매출 + 지갑 − 재고 원가
        var gross = BusinessV2Rules.settle(BusinessSector.FISHERY, 6_000, true, 0, false, 0, 0, 0, 1, 4);
        assertThat(gross.coinDelta()).isEqualTo(BusinessSector.FISHERY.settle(6_000, true, 0, false).coinDelta());
        assertThat(gross.netProfit()).isEqualTo(BusinessSector.FISHERY.settle(6_000, true, 0, false).netProfit());
        // 평판: 미션 +10 · 계약 +5 · 위약 −5 · 건너뛴 주 −10 (최대 3주) · 상한 넘은 차익 200냥마다 +1 (최대 5)
        assertThat(BusinessV2Rules.reputationDelta(true, true, 0, 0)).isEqualTo(15);
        assertThat(BusinessV2Rules.reputationDelta(false, false, 9, 10_000)).isEqualTo(-5 - 30 + 5);
    }

    @Test
    void fishDeliveryAndMarketSaleRaceOnlyOneWins() throws Exception {
        PlayerPrincipal me = act4Player(10_000);
        when(island.atNoryangjinMarket(me.accountId())).thenReturn(true);
        register(me, "FISHERY", WEEK1);
        for (int round = 0; round < 4; round++) {
            UUID fish = fish(me, 40);
            int r = round;
            List<Boolean> ok = race(
                    () -> business.deliver(me.playerId(), List.of(fish), null, "d-" + r + "-" + fish, Instant.now()),
                    () -> fishing.sell(me, fish, "s-" + r + "-" + fish));
            assertThat(ok).as("둘 중 하나만").containsOnlyOnce(true);
            String status = jdbc.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, fish);
            assertThat(status).isIn("BUSINESS", "SOLD");
            assertThat(jdbc.queryForObject("SELECT count(*) FROM business_stock WHERE source_id=?", Integer.class, fish))
                    .isEqualTo("BUSINESS".equals(status) ? 1 : 0);
        }
        // 납품한 생선은 시장에 팔 수 없고, 같은 생선을 다시 납품할 수도 없다
        UUID fish = fish(me, 40);
        business.deliver(me.playerId(), List.of(fish), null, "d1-" + fish, Instant.now());
        assertThatThrownBy(() -> fishing.sell(me, fish, "sell-after-" + fish)).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> business.deliver(me.playerId(), List.of(fish), null, "d2-" + fish, Instant.now()))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("납품할 수 없는 생선");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM business_stock WHERE source_id=?", Integer.class, fish)).isOne();
        // 남의 생선 (마켓 · 다른 사람에게서 온 것) 은 납품 불가, 한 줄이라도 실패하면 전부 되돌린다
        PlayerPrincipal other = act4Player(0);
        UUID theirs = fish(other, 40), mine = fish(me, 40);
        assertThatThrownBy(() -> business.deliver(me.playerId(), List.of(mine, theirs), null, "steal-" + theirs, Instant.now()))
                .isInstanceOf(ApiProblem.class);
        assertThat(jdbc.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, mine)).isEqualTo("OWNED");
        assertThat(jdbc.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, theirs)).isEqualTo("OWNED");
        // 같은 키 재전송 = 저장된 응답 (두 번 넣지 않음)
        var first = business.deliver(me.playerId(), List.of(mine), null, "replay-" + mine, Instant.now());
        var again = business.deliver(me.playerId(), List.of(mine), null, "replay-" + mine, Instant.now());
        assertThat(again.body().get("stockUnits").asInt()).isEqualTo(first.body().get("stockUnits").asInt());
        assertThat(again.body().get("stockValue").asLong()).isEqualTo(first.body().get("stockValue").asLong());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM business_stock WHERE source_id=?", Integer.class, mine)).isOne();
    }

    @Test
    void cropDeliveryAndSaleRaceOnlyOneAndBoughtCropsCannotBeDelivered() throws Exception {
        PlayerPrincipal me = act4Player(10_000);
        register(me, "AGRI", WEEK1);
        for (int round = 0; round < 3; round++) {
            grant(me, "CROP_LETTUCE", 1, "FARM_HARVEST");
            int r = round;
            List<Boolean> ok = race(
                    () -> business.deliver(me.playerId(), null, List.of(new BusinessService.CropLine("CROP_LETTUCE", 1)),
                            "cd-" + r + "-" + me.playerId(), Instant.now()),
                    () -> farm.sellCrops(me.accountId(), "CROP_LETTUCE", 1, "cs-" + r + "-" + me.playerId()));
            assertThat(ok).as("작물 한 개는 한쪽에만").containsOnlyOnce(true);
            assertThat(held(me, "CROP_LETTUCE")).isZero();
        }
        // 수확 기록 없이 들어온 작물 (마켓 부스 · 다른 경로) 은 납품 불가
        grant(me, "CROP_LETTUCE", 2, "MARKET_BOOTH_BUY");
        assertThatThrownBy(() -> business.deliver(me.playerId(), null, List.of(new BusinessService.CropLine("CROP_LETTUCE", 1)),
                "bought-" + me.playerId(), Instant.now())).isInstanceOf(ApiProblem.class).hasMessageContaining("직접 수확한");
        grant(me, "CROP_LETTUCE", 1, "FARM_HARVEST");
        assertThatThrownBy(() -> business.deliver(me.playerId(), null, List.of(new BusinessService.CropLine("CROP_LETTUCE", 2)),
                "two-" + me.playerId(), Instant.now())).isInstanceOf(ApiProblem.class);
        business.deliver(me.playerId(), null, List.of(new BusinessService.CropLine("CROP_LETTUCE", 1)), "one-" + me.playerId(), Instant.now());
        assertThat(held(me, "CROP_LETTUCE")).isEqualTo(2);
        // 업종에 맞지 않는 물건 · 이상한 수량
        assertThatThrownBy(() -> business.deliver(me.playerId(), List.of(fish(me, 30)), null, "fish-" + me.playerId(), Instant.now()))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("작물만");
        assertThatThrownBy(() -> business.deliver(me.playerId(), null, List.of(new BusinessService.CropLine("CROP_LETTUCE", -3)),
                "neg-" + me.playerId(), Instant.now())).isInstanceOf(ApiProblem.class);
        assertThatThrownBy(() -> business.deliver(me.playerId(), null, List.of(new BusinessService.CropLine("SEED_LETTUCE", 1)),
                "seed-" + me.playerId(), Instant.now())).isInstanceOf(ApiProblem.class);
    }

    @Test
    void weeklySettlementSellsStockWithinCapAndRaisesReputation() {
        PlayerPrincipal me = act4Player(10_000);
        UUID biz = register(me, "FISHERY", WEEK1);
        Instant at = WEEK1.plus(Duration.ofHours(1));
        List<UUID> fish = new ArrayList<>();
        for (int i = 0; i < 10; i++) fish.add(fish(me, 40, 100));
        business.deliver(me.playerId(), fish, null, "stock-" + biz, at);
        sales(me, "FISHING", 12, 250, at);
        completeMissions(me, biz, at);

        Instant settleAt = WEEK1.plus(Duration.ofHours(2));
        @SuppressWarnings("unchecked")
        var ops = (Map<String, Object>) tx.execute(s -> business.view(me.playerId(), settleAt)).get("operations");
        assertThat(ops.get("reputation")).isEqualTo(30);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM business_settlements WHERE business_id=?", Integer.class, biz))
                .as("조회만으로는 정산하지 않는다 (자동 정산 없음)").isZero();

        var r = tx.execute(s -> business.settle(me.playerId(), "settle-" + biz, settleAt));
        var st = r.body().get("statement");
        // 노점 · Lv1 · 평판 30 · 미션 완료 → 판매 상한 8개. 8 × 100 = 800 원가 · 차익 240 · 포장비 16
        assertThat(st.get("salesCap").intValue()).isEqualTo(8);
        assertThat(st.get("stockSold").intValue()).isEqualTo(8);
        assertThat(st.get("stockValue").longValue()).isEqualTo(800);
        assertThat(st.get("markup").longValue()).isEqualTo(240);
        assertThat(st.get("packagingCost").longValue()).isEqualTo(16);
        // 계약 = 판매 12 + 납품 10 ≥ 12. 보너스 = (3,000 + 800) × 20% = 760. 사업이 만든 돈 = 760 + 240 − 800 − 16 = 184 → 세금 18
        assertThat(st.get("bonus").longValue()).isEqualTo(760);
        assertThat(st.get("tax").longValue()).isEqualTo(18);
        assertThat(st.get("coinDelta").longValue()).isEqualTo(800 + 184 - 18);
        assertThat(st.get("netProfit").longValue()).isEqualTo(184 - 18);
        assertThat(r.body().get("profitable").asBoolean()).isTrue();
        assertThat(r.body().get("reputation").intValue()).isEqualTo(30 + 10 + 5);
        assertThat(balance(me)).isEqualTo(7_000 + 966);
        assertThat(jdbc.queryForObject("SELECT COALESCE(SUM(qty-sold_qty-discarded_qty),0) FROM business_stock WHERE business_id=?", Integer.class, biz))
                .isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT reputation FROM business_profiles WHERE id=?", Integer.class, biz)).isEqualTo(45);
        assertThat(jdbc.queryForList("SELECT reason FROM business_reputation_events WHERE business_id=? ORDER BY created_at,reason", String.class, biz))
                .containsExactlyInAnyOrder("MISSIONS_DONE", "CONTRACT_MET");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='BUSINESS_SETTLEMENT'",
                Integer.class, me.playerId())).isOne();
        // 같은 주 다시 정산 불가
        assertThatThrownBy(() -> tx.execute(s -> business.settle(me.playerId(), "again-" + biz, settleAt.plusSeconds(60))))
                .isInstanceOf(ApiProblem.class);
    }

    @Test
    void idleIncomeIsBlockedByPeriodLimitDecayAndProfitCap() {
        // (1) 3주 동안 정산을 미뤄도 밀린 매출 · 납품은 쌓이지 않는다: 구간 최대 7일, 14일 지난 재고는 폐기, 건너뛴 주마다 평판 −10
        PlayerPrincipal me = act4Player(10_000);
        UUID biz = register(me, "FISHERY", WEEK1);
        List<UUID> fish = new ArrayList<>();
        for (int i = 0; i < 5; i++) fish.add(fish(me, 40, 100));
        business.deliver(me.playerId(), fish, null, "old-" + biz, WEEK1.plusSeconds(60));
        sales(me, "FISHING", 20, 500, WEEK1.plusSeconds(120));
        Instant late = WEEK1.plus(Duration.ofDays(21)).plus(Duration.ofHours(2));
        var r = tx.execute(s -> business.settle(me.playerId(), "late-" + biz, late));
        var st = r.body().get("statement");
        assertThat(st.get("revenue").longValue()).isZero();
        assertThat(st.get("stockSold").intValue()).isZero();
        assertThat(st.get("stockValue").longValue()).isZero();
        assertThat(st.get("penalty").longValue()).isEqualTo(500);
        assertThat(st.get("coinDelta").longValue()).isEqualTo(-800 - 500);
        assertThat(jdbc.queryForObject("SELECT SUM(discarded_qty) FROM business_stock WHERE business_id=?", Integer.class, biz)).isEqualTo(5);
        assertThat(r.body().get("reputation").intValue()).isEqualTo(30 - 20 - 5);

        // (2) 7~14일 지난 재고는 반값
        PlayerPrincipal b = act4Player(10_000);
        UUID biz2 = register(b, "FISHERY", WEEK1);
        business.deliver(b.playerId(), List.of(fish(b, 40, 100), fish(b, 40, 100)), null, "stale-" + biz2, WEEK1.plusSeconds(60));
        var stale = tx.execute(s -> business.settle(b.playerId(), "stale-s-" + biz2, WEEK1.plus(Duration.ofDays(8)))).body().get("statement");
        assertThat(stale.get("stockSold").intValue()).isEqualTo(2);
        assertThat(stale.get("stockValue").longValue()).isEqualTo(100);

        // (3) 주간 순이익 상한 Lv1 1,500 · 판매 개수 상한 (미션 미완 → 노점 50% × 50% = 4개). 넘는 차익은 평판으로만
        PlayerPrincipal c = act4Player(10_000);
        UUID biz3 = register(c, "FISHERY", WEEK1);
        List<UUID> big = new ArrayList<>();
        for (int i = 0; i < 12; i++) big.add(fish(c, 40, 3_000));
        business.deliver(c.playerId(), big, null, "big-" + biz3, WEEK1.plusSeconds(60));
        var capped = tx.execute(s -> business.settle(c.playerId(), "cap-" + biz3, WEEK1.plus(Duration.ofHours(3))));
        var cs = capped.body().get("statement");
        boolean missions = capped.body().get("missionsDone").asBoolean();
        assertThat(missions).isFalse();
        assertThat(cs.get("stockSold").intValue()).isEqualTo(4);
        assertThat(cs.get("stockValue").longValue()).isEqualTo(12_000);
        assertThat(cs.get("netProfit").longValue()).isEqualTo(1_500);
        assertThat(cs.get("coinDelta").longValue()).isEqualTo(12_000 + 1_500);
        assertThat(cs.get("profitCapCut").longValue()).isPositive();
        assertThat(capped.body().get("reputation").intValue()).isEqualTo(30 + 5 + 5);
        assertThat(jdbc.queryForObject("SELECT COALESCE(SUM(qty-sold_qty-discarded_qty),0) FROM business_stock WHERE business_id=?", Integer.class, biz3))
                .as("못 판 재고는 다음 주로").isEqualTo(8);
    }

    @Test
    void concurrentEquipmentInvestmentsWithMoneyForOneSucceedOnce() throws Exception {
        PlayerPrincipal me = act4Player(7_000);
        UUID biz = register(me, "FISHERY", WEEK1); // 잔액 4,000 = Lv2 한 번만
        List<Boolean> ok = race(
                () -> business.upgradeEquipment(me.playerId(), null, "eq-a-" + biz, Instant.now()),
                () -> business.upgradeEquipment(me.playerId(), null, "eq-b-" + biz, Instant.now()),
                () -> business.upgradeEquipment(me.playerId(), 2, "eq-c-" + biz, Instant.now()));
        assertThat(ok).containsOnlyOnce(true);
        assertThat(balance(me)).isZero();
        assertThat(jdbc.queryForObject("SELECT equipment_level FROM business_profiles WHERE id=?", Integer.class, biz)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT investment_total FROM business_profiles WHERE id=?", Long.class, biz)).isEqualTo(4_000);
        assertThat(jdbc.queryForList("SELECT amount FROM coin_transactions WHERE player_id=? AND reason_type='BUSINESS_INVESTMENT'", Long.class,
                me.playerId())).containsExactly(-4_000L);
        assertThat(netWorth.of(me.playerId()).extra().get("business")).isEqualTo(3_000 + 4_000);
        // 같은 키 재전송은 저장된 응답, 돈은 한 번
        jdbc.update("UPDATE players SET coin_balance=20000 WHERE id=?", me.playerId());
        var first = business.upgradeEquipment(me.playerId(), 3, "eq-3-" + biz, Instant.now());
        var replay = business.upgradeEquipment(me.playerId(), 3, "eq-3-" + biz, Instant.now());
        assertThat(replay.body().get("coinBalance").asLong()).isEqualTo(first.body().get("coinBalance").asLong()).isEqualTo(10_000);
        assertThat(replay.body().get("level").asInt()).isEqualTo(3);
        assertThat(balance(me)).isEqualTo(10_000);
        assertThatThrownBy(() -> business.upgradeEquipment(me.playerId(), null, "eq-max-" + biz, Instant.now()))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("최고");
    }

    @Test
    void sectorSwitchOnlyEveryFourWeeksAndStocklessSectorsRefuseDelivery() {
        PlayerPrincipal me = act4Player(30_000);
        register(me, "MOTORSPORT", WEEK1);
        assertThatThrownBy(() -> business.deliver(me.playerId(), List.of(fish(me, 30)), null, "m-" + me.playerId(), Instant.now()))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("납품 재고를 쓰지 않아요");
        assertThatThrownBy(() -> tx.execute(s -> business.register(me.playerId(), "FISHERY", "sw1-" + me.playerId(), WEEK1.plus(Duration.ofDays(7)))))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("4주");
        tx.execute(s -> business.register(me.playerId(), "FISHERY", "sw2-" + me.playerId(), WEEK1.plus(Duration.ofDays(28))));
        assertThat(business.summary(me.playerId()).sector()).isEqualTo("FISHERY");
        // 사업장은 서버가 고른 것만 (기본 구현 = 노점만)
        PlayerPrincipal other = act4Player(10_000);
        assertThatThrownBy(() -> tx.execute(s -> business.register(other.playerId(), "AGRI", UUID.randomUUID(), "site-" + other.playerId(), WEEK1)))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("사업장");
    }

    // ---------------------------------------------------------------- helpers

    /** 이번 주 고른 미션 2개를 서버 기록으로 채운다 (납품은 이미, 손님 응대 · 전단은 여기서). */
    private void completeMissions(PlayerPrincipal me, UUID biz, Instant at) {
        var week = com.ssafy.seoulisland.economy.UpkeepService.weekStart(at);
        var chosen = BusinessV2Rules.weeklyMissions(BusinessSector.FISHERY, biz, week);
        if (chosen.contains(BusinessV2Rules.CUSTOMER)) {
            String answer = BusinessV2Rules.customerOrder(BusinessSector.FISHERY, biz, week).answer();
            var wrong = BusinessV2Rules.customerOrder(BusinessSector.FISHERY, biz, week).options().stream().filter(o -> !o.equals(answer)).findFirst().orElseThrow();
            assertThat(business.serveCustomer(me.playerId(), wrong, "c-wrong-" + biz, at).body().get("correct").asBoolean()).isFalse();
            assertThat(business.serveCustomer(me.playerId(), answer, "c-ok-" + biz, at).body().get("correct").asBoolean()).isTrue();
            assertThatThrownBy(() -> business.serveCustomer(me.playerId(), answer, "c-again-" + biz, at)).isInstanceOf(ApiProblem.class);
        } else {
            assertThatThrownBy(() -> business.serveCustomer(me.playerId(), "참돔", "c-none-" + biz, at)).isInstanceOf(ApiProblem.class)
                    .hasMessageContaining("이번 주에는");
        }
        if (chosen.contains(BusinessV2Rules.FLYER)) {
            UUID run = UUID.randomUUID();
            UUID def = jdbc.queryForObject("SELECT quest_definition_id FROM quest_checkpoints GROUP BY 1 HAVING count(*) >= 3 LIMIT 1", UUID.class);
            jdbc.update("""
                    INSERT INTO quest_runs(id,player_id,quest_definition_id,attempt_no,status,target_count,reward_coins_snapshot,content_version_id)
                    VALUES (?,?,?,1,'CLAIMED',3,0,(SELECT id FROM content_versions LIMIT 1))
                    """, run, me.playerId(), def);
            jdbc.update("""
                    INSERT INTO quest_run_checkpoints(quest_run_id,checkpoint_id,reached_at)
                    SELECT ?, id, ? FROM quest_checkpoints WHERE quest_definition_id=? LIMIT 3
                    """, run, java.sql.Timestamp.from(at), def);
        }
    }

    private List<Boolean> race(Callable<?>... actions) throws Exception {
        CountDownLatch go = new CountDownLatch(1);
        List<CompletableFuture<Boolean>> calls = new ArrayList<>();
        for (Callable<?> a : actions)
            calls.add(CompletableFuture.supplyAsync(() -> {
                try {
                    go.await();
                    a.call();
                    return true;
                } catch (ApiProblem e) {
                    return false;
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }));
        go.countDown();
        List<Boolean> out = new ArrayList<>();
        for (var c : calls) out.add(c.get());
        return out;
    }

    private PlayerPrincipal act4Player(long coins) {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,?)", id, account, "b2" + id.toString().substring(0, 8), coins);
        jdbc.update("INSERT INTO main_story_campaign(player_id,act) VALUES (?,'ACT4')", id);
        return new PlayerPrincipal(account, id, "사장님");
    }

    private UUID register(PlayerPrincipal me, String sector, Instant at) {
        var r = tx.execute(s -> business.register(me.playerId(), sector, "reg-" + me.playerId(), at));
        return UUID.fromString(r.body().get("businessId").asString());
    }

    private UUID fish(PlayerPrincipal me, int length) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,status,caught_at) VALUES (?,?,'MINNOW',?,'OWNED',now())",
                id, me.playerId(), Math.min(length, 9));
        return id;
    }

    private UUID fish(PlayerPrincipal me, int length, long salePrice) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,status,caught_at,sale_price) VALUES (?,?,'SEA_BREAM',?,'OWNED',now(),?)
                """, id, me.playerId(), length, salePrice);
        return id;
    }

    private void grant(PlayerPrincipal me, String item, int qty, String reason) {
        UUID op = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,?,?,?,'COMMITTED')",
                op, me.playerId(), "TEST_GRANT", "g-" + op, "0".repeat(64));
        tx.executeWithoutResult(s -> farmInventory.grant(me.playerId(), item, qty, reason, op, op));
    }

    private int held(PlayerPrincipal me, String item) {
        return jdbc.queryForObject("""
                SELECT COALESCE(SUM(s.quantity),0)::int FROM inventory_stacks s JOIN item_definitions d ON d.id=s.item_definition_id
                 WHERE s.player_id=? AND d.code=?
                """, Integer.class, me.playerId(), item);
    }

    private void sales(PlayerPrincipal me, String content, int count, long each, Instant at) {
        for (int i = 0; i < count; i++)
            jdbc.update("INSERT INTO income_events(player_id,content_key,base_amount,paid_amount,created_at) VALUES (?,?,?,?,?)",
                    me.playerId(), content, each, each, java.sql.Timestamp.from(at.plusSeconds(i)));
    }

    private long balance(PlayerPrincipal me) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId());
    }
}
