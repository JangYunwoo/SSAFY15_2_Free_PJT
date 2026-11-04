package com.ssafy.seoulisland.economy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.booth.MarketBoothService;
import com.ssafy.seoulisland.farm.DailyCropSaleCap;
import com.ssafy.seoulisland.farm.FarmService;
import com.ssafy.seoulisland.fishing.FishingMarketService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.support.FakeIslandPositions;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 13번 10장 #4 (정할 것 #2 · #3, 9-4 동시 보상 · 한도 우회): 작물 하루 판매 한도(2,000 넘으면 50%, 부스 포함, 이 테스트는 켜서 돌림)와
 * 하루 전체 활동 수입 소프트캡(6,000 넘으면 30% — 10장 #10, 일회성 · 시즌 · 사업 정산 제외).
 * 다른 판 · 다른 판매가 동시에 와도 합계가 한도 + 비율 규칙을 정확히 지키고, 피로도 연속을 두 번 같은 값으로 읽지 않는다.
 * 하루 경계(KST 05:00) 앞뒤. 금액은 서버가 정한다 (요청에 금액 필드가 없음 · HTTP 위조는 FarmApiTest).
 */
@Tag("postgres")
@SpringBootTest(properties = "app.farm.sale-cap.enabled=true")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.context.annotation.Import(FakeIslandPositions.Config.class)
class DailyCapsPostgresTest {
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    @Autowired JdbcClient db;
    @Autowired TransactionTemplate tx;
    @Autowired DailyActiveIncomeSoftCap softCap;
    @Autowired DailyCropSaleCap cropCap;
    @Autowired DailyGameRewardCap gameCap;
    @Autowired IncomeFatigue income;
    @Autowired FarmService farm;
    @Autowired MarketBoothService booths;
    @Autowired FishingMarketService fishMarket;
    @MockitoBean Island island;

    PlayerPrincipal player() {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')").param(account).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,0)").params(id, account, "dc" + id.toString().substring(0, 8)).update();
        when(island.atGyeongdongMarket(account)).thenReturn(true);
        when(island.atNoryangjinMarket(account)).thenReturn(true);
        return new PlayerPrincipal(account, id, "한도");
    }

    long balance(UUID p) { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single(); }

    long sum(UUID p, String reason) {
        return db.sql("SELECT COALESCE(SUM(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type=?").params(p, reason).query(Long.class).single();
    }

    void ledgerRow(UUID p, long amount, String reason, Instant at) {
        db.sql("UPDATE players SET coin_balance = coin_balance + ? WHERE id=?").params(amount, p).update();
        db.sql("INSERT INTO coin_transactions(player_id, amount, balance_after, reason_type, created_at) VALUES (?, ?, (SELECT coin_balance FROM players WHERE id=?), ?, ?)")
                .params(p, amount, p, reason, Timestamp.from(at)).update();
    }

    void give(UUID p, String code, int quantity) {
        db.sql("INSERT INTO item_definitions(code,name,item_type,base_price,stackable,tradable) VALUES (?,?,'RESOURCE',0,TRUE,FALSE) ON CONFLICT(code) DO NOTHING")
                .params(code, code).update();
        db.sql("INSERT INTO inventory_stacks(player_id,item_definition_id,quantity) SELECT ?,id,? FROM item_definitions WHERE code=?")
                .params(p, quantity, code).update();
    }

    /** 같은 출발선에서 동시에 돌린다. */
    static <T> List<T> concurrently(List<Callable<T>> jobs) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(jobs.size());
        try {
            CountDownLatch go = new CountDownLatch(1);
            List<Future<T>> futures = new ArrayList<>();
            for (Callable<T> job : jobs) futures.add(pool.submit(() -> { go.await(); return job.call(); }));
            go.countDown();
            List<T> out = new ArrayList<>();
            for (Future<T> f : futures) out.add(f.get(60, TimeUnit.SECONDS));
            return out;
        } finally {
            pool.shutdownNow();
        }
    }

    long lockedGameReward(UUID p, IncomeSource source, long reward, Instant now) {
        return tx.execute(s -> {
            db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(p).query(UUID.class).single();
            long coins = gameCap.clamp(p, source, reward, now);
            if (coins > 0) db.sql("UPDATE players SET coin_balance=coin_balance+? WHERE id=?").params(coins, p).update();
            if (coins > 0) db.sql("INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type) VALUES (?,?,(SELECT coin_balance FROM players WHERE id=?),'GAME_REWARD')")
                    .params(p, coins, p).update();
            return coins;
        });
    }

    @Test
    void softCapRuleIsExactAndRoundsDown() {
        assertThat(DailyActiveIncomeSoftCap.soft(500, 0, 6_000, 3_000)).isEqualTo(500);
        assertThat(DailyActiveIncomeSoftCap.soft(200, 5_900, 6_000, 3_000)).as("100 제값 + 100 의 30%").isEqualTo(130);
        assertThat(DailyActiveIncomeSoftCap.soft(101, 6_000, 6_000, 3_000)).as("넘은 뒤 30% 내림").isEqualTo(30);
        assertThat(DailyActiveIncomeSoftCap.soft(200, 5_900, 6_000, DailyCropSaleCap.OVER_BPS)).as("작물 한도는 50% (고나현 값)").isEqualTo(150);
        assertThat(DailyActiveIncomeSoftCap.soft(1, 9_000, 6_000, 3_000)).isZero();
        assertThat(DailyActiveIncomeSoftCap.soft(-5, 0, 6_000, 3_000)).as("음수는 0").isZero();
        assertThat(softCap.enabled()).as("DAILY_ACTIVE_SOFT_CAP 기본 꺼짐").isFalse();
        assertThat(softCap.threshold()).isEqualTo(6_000);
        assertThat(softCap.overBps()).as("DAILY_ACTIVE_SOFT_CAP_OVER_BPS 기본 30%").isEqualTo(DailyActiveIncomeSoftCap.DEFAULT_OVER_BPS).isEqualTo(3_000);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> new DailyActiveIncomeSoftCap(db, true, 6_000, 10_001))
                .isInstanceOf(IllegalArgumentException.class);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> new DailyActiveIncomeSoftCap(db, true, 6_000, -1))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(cropCap.cap()).isEqualTo(2_000);
    }

    @Test
    void concurrentGameRewardsFromDifferentMatchesNeverExceedTheSoftCapRule() throws Exception {
        UUID p = player().playerId();
        Instant now = Instant.now();
        ledgerRow(p, 1_500, "FISH_SALE", now.minusSeconds(120));
        ledgerRow(p, 2_000, "FARM_CROP_SELL", now.minusSeconds(110));
        ledgerRow(p, 2_000, "QUEST_REWARD", now.minusSeconds(100)); // 활동 수입 5,500
        List<Long> paid = concurrently(List.of(
                () -> lockedGameReward(p, IncomeSource.KART, 800, now),
                () -> lockedGameReward(p, IncomeSource.SURVIVAL, 800, now)));
        // 한 줄로 서서: 첫 판 500 제값 + 300×30% = 590, 둘째 판 800×30% = 240 → 합 830 (둘 다 590 이면 한도 우회)
        assertThat(paid).containsExactlyInAnyOrder(590L, 240L);
        assertThat(sum(p, "GAME_REWARD")).isEqualTo(830);
        assertThat(softCap.earnedToday(p, now)).isEqualTo(5_500 + 830);
        // 수입 원장: 기준 금액 그대로 · 지급은 깎인 값
        assertThat(db.sql("SELECT COALESCE(SUM(base_amount),0) - COALESCE(SUM(paid_amount),0) FROM income_events WHERE player_id=?")
                .param(p).query(Long.class).single()).isEqualTo(1_600 - 830);
    }

    @Test
    void concurrentRewardsDoNotReadTheFatigueStreakTwice() throws Exception {
        UUID p = player().playerId();
        Instant now = Instant.now();
        for (int i = 5; i >= 1; i--) income.record(p, IncomeSource.MINIGAME, 100, 100, IncomeFatigue.FULL_BPS, now.minusSeconds(60L * i));
        List<Long> paid = concurrently(List.of(
                () -> lockedGameReward(p, IncomeSource.MINIGAME, 1_000, now),
                () -> lockedGameReward(p, IncomeSource.MINIGAME, 1_000, now)));
        // 6번째 판 −8% (920), 7번째 판 −16% (840). 둘 다 920 이면 연속을 같은 값으로 두 번 읽은 것
        assertThat(paid).containsExactlyInAnyOrder(920L, 840L);
    }

    @Test
    void concurrentCropSalesStraddlingTheFarmCapPayExactlyCapPlusHalf() throws Exception {
        PlayerPrincipal me = player();
        UUID p = me.playerId();
        Instant now = Instant.now();
        ledgerRow(p, 1_800, "FARM_CROP_SELL", now.minusSeconds(60)); // 작물 한도 2,000 까지 200 남음
        give(p, "CROP_LETTUCE", 20); // 상추 45냥
        List<tools.jackson.databind.JsonNode> res = concurrently(List.of(
                () -> farm.sellCrops(me.accountId(), "CROP_LETTUCE", 10, UUID.randomUUID().toString()).body(),
                () -> farm.sellCrops(me.accountId(), "CROP_LETTUCE", 10, UUID.randomUUID().toString()).body()));
        // 450 + 450: 첫 판매 200 제값 + 250×50% = 325, 둘째 450×50% = 225 → 550 (한도 + 50% 규칙 그대로)
        assertThat(res).extracting(r -> r.path("paidCoins").asLong()).containsExactlyInAnyOrder(325L, 225L);
        assertThat(res).extracting(r -> r.path("amount").asLong()).as("제값은 그대로 보여 줌").containsOnly(450L);
        assertThat(sum(p, "FARM_CROP_SELL")).isEqualTo(1_800 + 550);
        assertThat(balance(p)).isEqualTo(1_800 + 550);
        assertThat(cropCap.soldToday(p, now)).isEqualTo(2_350);
    }

    @Test
    void boothCropsShareTheFarmCapWithTheFarmShop() {
        PlayerPrincipal me = player();
        UUID p = me.playerId();
        Instant now = Instant.now();
        ledgerRow(p, 2_000, "FARM_CROP_SELL", now.minusSeconds(60)); // 텃밭 상점에서 한도 다 씀
        give(p, "CROP_LETTUCE", 10);
        var sold = booths.sell(me, "vegetable", new MarketBoothService.SellRequest(
                List.of(new MarketBoothService.CropLine("CROP_LETTUCE", 10)), List.of(), false), UUID.randomUUID().toString()).body();
        assertThat(sold.path("total").asLong()).isEqualTo(450L);
        assertThat(sold.path("paidCoins").asLong()).as("부스도 같은 한도: 50%").isEqualTo(225L);
        assertThat(sum(p, "FARM_CROP_SELL")).isEqualTo(2_225);
        assertThat(db.sql("SELECT paid_amount FROM income_events WHERE player_id=? AND content_key='FARMING' AND base_amount=450").param(p)
                .query(Long.class).single()).isEqualTo(225);
    }

    @Test
    void fishSaleOverTheSoftCapIsHalvedButTheFishIsSoldAtItsServerPrice() {
        PlayerPrincipal me = player();
        UUID p = me.playerId();
        Instant now = Instant.now();
        ledgerRow(p, 3_000, "GAME_REWARD", now.minusSeconds(90));
        ledgerRow(p, 3_000, "QUEST_REWARD", now.minusSeconds(80)); // 활동 수입 6,000 = 기준
        UUID fish = UUID.randomUUID();
        db.sql("INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,status,caught_at) VALUES (?,?,'MINNOW',6,'OWNED',now())").params(fish, p).update();
        var res = fishMarket.sell(me, fish, UUID.randomUUID().toString()).body();
        assertThat(res.path("salePrice").asLong()).isEqualTo(17L);
        assertThat(res.path("paidCoins").asLong()).as("17 × 30% 내림").isEqualTo(5L);
        assertThat(sum(p, "FISH_SALE")).isEqualTo(5);
        assertThat(db.sql("SELECT sold_price FROM sea_fish_catches WHERE id=?").param(fish).query(Long.class).single()).isEqualTo(17);
        assertThat(balance(p)).isEqualTo(6_005);
    }

    @Test
    void oneOffSeasonAndBusinessIncomeAreOutsideTheSoftCap() {
        UUID p = player().playerId();
        Instant now = Instant.now();
        ledgerRow(p, 5_000, "MAIN_STORY_REWARD", now.minusSeconds(90));
        ledgerRow(p, 8_000, "SEASON_REWARD", now.minusSeconds(80));
        ledgerRow(p, 3_000, "BUSINESS_SETTLEMENT", now.minusSeconds(70));
        ledgerRow(p, 800, "FISH_COLLECTION_REWARD", now.minusSeconds(60));
        ledgerRow(p, 4_000, "MARKET_SELL", now.minusSeconds(50));
        ledgerRow(p, 2_000, "ADMIN_ADJUSTMENT", now.minusSeconds(40));
        assertThat(softCap.earnedToday(p, now)).as("일회성 · 시즌 · 사업 · 이동 · 관리자는 세지 않음").isZero();
        assertThat(softCap.apply(p, 1_000, now)).isEqualTo(1_000);
    }

    @Test
    void dayBoundaryAt0500Kst() {
        UUID p = player().playerId();
        Instant boundary = LocalDate.now(SEOUL).minusDays(1).atTime(5, 0).atZone(SEOUL).toInstant();
        Instant before = boundary.minusSeconds(30), after = boundary.plusSeconds(30);
        ledgerRow(p, 6_000, "GAME_REWARD", boundary.minusSeconds(60)); // 전날 게임 하루에 기준 도달
        ledgerRow(p, 2_000, "FARM_CROP_SELL", boundary.minusSeconds(50));
        assertThat(softCap.apply(p, 1_000, before)).as("경계 앞: 30%").isEqualTo(300);
        assertThat(cropCap.apply(p, 1_000, before)).isEqualTo(500);
        assertThat(softCap.apply(p, 1_000, after)).as("경계 뒤: 새 하루, 제값").isEqualTo(1_000);
        assertThat(cropCap.apply(p, 1_000, after)).isEqualTo(1_000);
    }

    @Test
    void flagsOffPayInFull() {
        UUID p = player().playerId();
        Instant now = Instant.now();
        ledgerRow(p, 10_000, "GAME_REWARD", now.minusSeconds(60));
        ledgerRow(p, 5_000, "FARM_CROP_SELL", now.minusSeconds(50));
        assertThat(new DailyActiveIncomeSoftCap(db, false, 6_000, 3_000).apply(p, 1_000, now)).isEqualTo(1_000);
        assertThat(new DailyCropSaleCap(db, false, 2_000).apply(p, 1_000, now)).as("FARM_SALE_DAILY_CAP 꺼짐 = 예전 그대로").isEqualTo(1_000);
        assertThat(softCap.apply(p, 1_000, now)).isEqualTo(300);
        assertThat(cropCap.apply(p, 1_000, now)).isEqualTo(500);
    }
}
