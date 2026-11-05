package com.ssafy.seoulisland.economy;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.admin.AdminIncomeService;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 2번작업 4단계: 반복 피로도 · 수입 원장 · 순자산(대출 차감) · 관리자 시간당 순수입 · 성장 시간 시뮬레이션. */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class IncomeEconomyPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired org.springframework.jdbc.core.simple.JdbcClient db;
    @Autowired DailyGameRewardCap cap;
    @Autowired IncomeFatigue fatigue;
    @Autowired NetWorthService netWorth;
    @Autowired AdminIncomeService adminIncome;
    @Autowired com.ssafy.seoulisland.farm.FarmInventory inventory;

    private UUID player(long coins) {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,?)", id, account, "inc" + id.toString().substring(0, 8), coins);
        return id;
    }

    @Test
    void repeatingSameContentDecaysAndOtherContentRestores() {
        UUID p = player(0);
        Instant t = Instant.now().minusSeconds(60);
        List<Long> kart = new ArrayList<>();
        for (int i = 0; i < 7; i++) kart.add(cap.clamp(p, IncomeSource.KART, 100, t.plusMillis(i * 10L)));
        assertThat(kart).containsExactly(100L, 100L, 100L, 100L, 100L, 92L, 84L);
        // 다른 콘텐츠(미니게임)는 제값, 그 뒤 카트도 연속이 끊겨 다시 제값
        assertThat(cap.clamp(p, IncomeSource.MINIGAME, 100, t.plusMillis(100))).isEqualTo(100);
        assertThat(cap.clamp(p, IncomeSource.KART, 100, t.plusMillis(110))).isEqualTo(100);
        // 피로도 대상이 아닌 수입(낚시 판매)도 기록만으로 연속을 끊는다
        fatigue.record(p, IncomeSource.FISHING, 300, 300, IncomeFatigue.FULL_BPS, t.plusMillis(120));
        assertThat(fatigue.streak(p, IncomeSource.KART, t.plusMillis(130))).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM income_events WHERE player_id=? AND fatigue_bps<10000", Integer.class, p)).isEqualTo(2);
    }

    @Test
    void dailyCapStillAppliesAfterFatigueAndZeroPaidIsRecorded() {
        UUID p = player(0);
        Instant now = Instant.now();
        jdbc.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type) VALUES (?,?,?,?,'GAME_REWARD')",
                UUID.randomUUID(), p, cap.cap(), cap.cap());
        assertThat(cap.clamp(p, IncomeSource.SURVIVAL, 200, now)).isZero();
        assertThat(jdbc.queryForObject("SELECT paid_amount FROM income_events WHERE player_id=?", Long.class, p)).isZero();
        // 콘텐츠를 모르는 옛 경로는 원장을 남기지 않는다
        assertThat(cap.clamp(p, 200, now)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM income_events WHERE player_id=?", Integer.class, p)).isOne();
    }

    @Test
    void development_bonus_applies_before_game_fatigue_and_daily_cap() {
        UUID p = player(0), noXp = player(0);
        jdbc.update("INSERT INTO development_xp_accounts(player_id,total_xp,updated_at) VALUES (?,2000,now())", p);
        Instant now = Instant.now();
        assertThat(cap.clamp(noXp, IncomeSource.KART, 101, now)).isEqualTo(101);
        assertThat(cap.clamp(p, IncomeSource.KART, 101, now)).isEqualTo(121);
        for (int i = 0; i < 4; i++) cap.clamp(p, IncomeSource.KART, 100, now.plusMillis(i + 1));
        assertThat(cap.clamp(p, IncomeSource.KART, 100, now.plusMillis(10))).isEqualTo(110);
        jdbc.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type) VALUES (?,?,?,?,'GAME_REWARD')",
                UUID.randomUUID(), p, cap.cap() - 50, cap.cap() - 50);
        assertThat(cap.clamp(p, IncomeSource.SURVIVAL, 100, now.plusMillis(20))).isEqualTo(50);
        jdbc.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type) VALUES (?,?,50,?,'GAME_REWARD')",
                UUID.randomUUID(), p, cap.cap());
        assertThat(cap.clamp(p, IncomeSource.SURVIVAL, 100, now.plusMillis(30))).isZero();
    }

    @Test
    void boosted_player_receives_no_bonus_on_casino_lottery_or_refunds() {
        UUID p = player(0);
        jdbc.update("INSERT INTO development_xp_accounts(player_id,total_xp,updated_at) VALUES (?,2000,now())", p);
        assertThat(DevelopmentIncomeBonus.apply(db, p, CoinReasonType.FISH_SALE, 100)).isEqualTo(120);
        for (CoinReasonType excluded : List.of(CoinReasonType.CASINO_PRIZE, CoinReasonType.CASINO_CHIP_SELL,
                CoinReasonType.LOTTERY_PRIZE, CoinReasonType.REFUND, CoinReasonType.LOAN_DISBURSE,
                CoinReasonType.ADMIN_ADJUSTMENT)) {
            assertThat(DevelopmentIncomeBonus.apply(db, p, excluded, 100)).as(excluded.name()).isEqualTo(100);
        }
        assertThat(DevelopmentIncomeBonus.apply(db, player(0), CoinReasonType.FISH_SALE, 100)).isEqualTo(100);
    }

    @Test
    void netWorthSubtractsLoansSoBorrowedAssetsDoNotCount() {
        UUID p = player(1_000);
        jdbc.update("INSERT INTO player_vehicle_models(player_id,model_code,price_paid,business_operation_id) VALUES (?,?,?,?)",
                p, "kei-common", 800, operation(p, "VEHICLE_MODEL_BUY"));
        var before = netWorth.of(p);
        long extra = before.extra().values().stream().mapToLong(Long::longValue).sum();
        assertThat(before.cash()).isEqualTo(1_000);
        assertThat(before.vehicles()).isEqualTo(800);
        assertThat(before.total()).isEqualTo(1_800 + extra);

        // 현금 대출 3,000냥: 현금은 늘지만 남은 원금 + 이자가 빠져 순자산은 이자만큼 줄어든다
        UUID asset = UUID.randomUUID();
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'VEHICLE',?,'ACTIVE')", asset, p);
        jdbc.update("""
                INSERT INTO loans(id,player_id,kind,collateral_asset_id,principal,principal_left,interest_left,daily_rate_bps,
                                  accrued_until,due_at,foreclose_at,business_operation_id)
                VALUES (?,?,'CASH',?,3000,3000,30,100,now(),now()+interval '7 days',now()+interval '8 days',?)
                """, UUID.randomUUID(), p, asset, operation(p, "LOAN_CASH"));
        jdbc.update("UPDATE players SET coin_balance=coin_balance+3000 WHERE id=?", p);
        var after = netWorth.of(p);
        assertThat(after.loans()).isEqualTo(3_030);
        assertThat(after.total()).isEqualTo(before.total() - 30);
    }

    @Test
    void adminIncomeShowsTableAndFlagsContentAboveTwiceMedian() {
        UUID p = player(0), q = player(0);
        Instant recent = Instant.now().minusSeconds(1800);
        fatigue.record(p, IncomeSource.MINIGAME, 500, 500, IncomeFatigue.FULL_BPS, recent);
        fatigue.record(q, IncomeSource.DELIVERY, 600, 600, IncomeFatigue.FULL_BPS, recent);
        fatigue.record(p, IncomeSource.FARMING, 550, 550, IncomeFatigue.FULL_BPS, recent);
        fatigue.record(q, IncomeSource.MARKET, 50_000, 50_000, IncomeFatigue.FULL_BPS, recent);
        Map<String, Object> out = adminIncome.income(1);
        @SuppressWarnings("unchecked") var rows = (List<Map<String, Object>>) out.get("sources");
        assertThat(rows).extracting(r -> r.get("key"))
                .containsAll(List.of("DELIVERY", "MINIGAME", "FISHING", "FARMING", "KART", "RACING", "CASINO"));
        assertThat(row(rows, "MARKET").get("overMedian")).isEqualTo(true);
        // 다른 테스트의 원장이 섞여도 판정 규칙은 같다: p50 > 전체 p50 중앙값 × 2
        long median = ((Number) out.get("medianP50")).longValue();
        for (var r : rows) {
            @SuppressWarnings("unchecked") var o = (Map<String, Object>) r.get("observed");
            boolean expected = o != null && median > 0 && ((Number) o.get("p50")).longValue() > median * 2;
            assertThat(r.get("overMedian")).as(r.get("key").toString()).isEqualTo(expected);
        }
        assertThat(row(rows, "CASINO").get("countsAsIncome")).isEqualTo(false);
    }

    /**
     * 첫 차 · 첫 집 · 프리미엄 아파트까지 걸리는 순수 플레이 시간 (문종빈/1031 2번 작업 4단계).
     * 수입원 표의 설계 시간당 순수입을 돌아가며 했을 때(피로도 없이 순환) 기준. 가격은 실제 DB 카탈로그.
     * 숫자를 고정하지 않고 출력해 문서와 운영 조정에 쓴다 — 단, 한 시간 안에 첫 차를 살 만큼 빠르면 안 된다.
     */
    @Test
    void simulateTimeToFirstCarHomeAndPremiumApartment() {
        double hourly = IncomeSource.activeEarners().stream().mapToLong(IncomeSource::hourlyNet).average().orElseThrow();
        long car = jdbc.queryForObject("""
                SELECT MIN(g.price) FROM vehicle_models m JOIN vehicle_grades g ON g.code=m.grade_code
                WHERE NOT m.starter AND m.status='ACTIVE'
                """, Long.class);
        long home = jdbc.queryForObject("""
                SELECT MIN(base_price) FROM property_parcels WHERE property_class IN ('HOME','APARTMENT','OFFICETEL') AND sale_status='AVAILABLE'
                """, Long.class);
        Long premium = jdbc.queryForObject("""
                SELECT MAX(base_price) FROM property_parcels WHERE property_class='APARTMENT' AND property_type='PENTHOUSE'
                """, Long.class);
        double homeDown = home * (100 - com.ssafy.seoulisland.loan.LoanProperties.defaults().ltvPct()) / 100.0;
        double carHours = car / hourly;
        double homeHours = (car + homeDown) / hourly;
        double homeFullHours = (car + home) / hourly;
        double premiumHours = (car + home + (premium == null ? 0 : premium)) / hourly;
        System.out.printf("[economy-sim] hourlyNet=%.0f car=%d (%.1fh) homeDown=%.0f (cum %.1fh) homeFull=%d (cum %.1fh) premium=%s (cum %.1fh)%n",
                hourly, car, carHours, homeDown, homeHours, home, homeFullHours, premium, premiumHours);
        assertThat(carHours).isGreaterThan(0.5);
        assertThat(premium).isNotNull();
        pacingPaths(hourly, car, premium);
    }

    /**
     * 11번 4-c 속도 장치를 켰을 때 (문서 2-2 표). 첫 집 = 가장 싼 오피스텔을 대출 70% 로 사고 4장 상환 · 유지비 1주 · 잔액 남기기 (차 뒤 추가 냥).
     * 프리미엄(누적) = 차 + 첫 집 + 펜트하우스(대출이면 계약금만, premium-requires-no-loan 이면 현금 전액) + 다음 주 유지비(첫 집 · 차 · 펜트하우스).
     * 이자는 1일치로 본다. 숫자를 고정하지 않고 출력한다 — 문서 2-2 에 옮겨 적는다.
     */
    private void pacingPaths(double hourly, long car, long penthouse) {
        var loan = com.ssafy.seoulisland.loan.LoanProperties.defaults();
        var upkeep = UpkeepProperties.defaults();
        long keep = 300; // app.story.upkeep-keep-balance 기본
        long officetel = jdbc.queryForObject("SELECT MIN(base_price) FROM property_parcels WHERE property_class='OFFICETEL'", Long.class);
        String officetelType = jdbc.queryForObject(
                "SELECT property_type FROM property_parcels WHERE property_class='OFFICETEL' ORDER BY base_price, parcel_code LIMIT 1", String.class);
        long principal = officetel * loan.ltvPct() / 100;
        long down = officetel - principal;
        long interest = principal * loan.dailyRateBps() / 10_000;
        long firstWeek = upkeep.home(officetelType) + upkeep.vehicleWeekly();
        long penthouseDown = penthouse - penthouse * loan.ltvPct() / 100;
        StringBuilder out = new StringBuilder(String.format("[economy-sim 4-c] hourly=%.0f officetel=%d down=%d principal=%d penthouse=%d", hourly, officetel, down, principal, penthouse));
        for (int bps : new int[] {0, 5000, 10_000}) {
            long principalRepaid = bps == 0 ? 0 : new com.ssafy.seoulisland.story.StoryPacingProperties(bps, 100, false).requiredPrincipal(principal);
            long repay = bps == 0 ? 1 : principalRepaid + interest;
            long firstHome = down + repay + firstWeek + keep;
            long nextWeek = firstWeek + upkeep.home("PENTHOUSE");
            long premiumLoan = car + firstHome + penthouseDown + nextWeek;
            long premiumNoLoanKeepHome = car + firstHome + penthouse + nextWeek;
            long premiumNoLoanRepaidHome = premiumNoLoanKeepHome + (principal - principalRepaid) + (bps == 10_000 ? 0 : interest);
            out.append(String.format("%n  bps=%d firstHome=+%d (+%.1fh after car) | premium loan=%d (%.1fh) | no-loan keep home loan=%d (%.1fh) | no-loan home repaid=%d (%.1fh)",
                    bps, firstHome, firstHome / hourly, premiumLoan, premiumLoan / hourly,
                    premiumNoLoanKeepHome, premiumNoLoanKeepHome / hourly, premiumNoLoanRepaidHome, premiumNoLoanRepaidHome / hourly));
            assertThat(premiumNoLoanKeepHome).as("담보 대출 금지가 프리미엄을 늦춘다").isGreaterThan(premiumLoan);
        }
        System.out.println(out);
    }

    private static Map<String, Object> row(List<Map<String, Object>> rows, String key) {
        return rows.stream().filter(r -> r.get("key").equals(key)).findFirst().orElseThrow();
    }

    /** 2번작업 5단계: 시장 부스에서 판 작물 · 생선도 수입 원장에 남는다 (카지노 칩 환급은 수입이 아니다). */
    @Test
    void boothCropAndFishSalesAreRecordedAsIncome() {
        UUID p = player(0);
        inventory.credit(p, 300, "FISH_SALE", null, null);
        inventory.credit(p, 200, "FARM_CROP_SELL", null, null);
        inventory.credit(p, 900, "CASINO_CHIP_SELL", null, null);
        assertThat(jdbc.queryForList("SELECT content_key FROM income_events WHERE player_id=? ORDER BY created_at, content_key", String.class, p))
                .containsExactlyInAnyOrder("FISHING", "FARMING");
    }

    private UUID operation(UUID p, String type) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,?,?,?,'COMMITTED')",
                id, p, type, id.toString(), "0".repeat(64));
        return id;
    }
}
