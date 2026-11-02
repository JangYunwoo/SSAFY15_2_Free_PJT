package com.ssafy.seoulisland.story;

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

import com.ssafy.seoulisland.economy.UpkeepService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 2번작업 5단계 집 · 차 · 레이싱 성장:
 * 첫 레이스 뒤 직접 번 순수입으로 첫 차 저축, 가구 배치 없이 상환 → 주간 유지비 정산(잔액 유지), 프리미엄 아파트 · 레이싱 숙련 현황.
 */
@SpringBootTest(properties = { "app.story.first-car-savings=2000", "app.story.upkeep-keep-balance=300" })
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class StoryHomeCarGrowthPostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired MainStoryService story;
    @Autowired UpkeepService upkeep;
    @Autowired LongGoalService longGoals;
    @Autowired TransactionTemplate tx;

    // Value: protects=1101 #11 the first-car savings step was removed; parked savers move straight to buying a car; fails_when=a player stays stuck on SAVE_FOR_FIRST_CAR; why_new=chapter 3 reorder; seam=none; no_claim=prices
    @Test
    void parkedFirstCarSaverMovesToBuyingACar() {
        UUID p = player(0);
        park(p, 3, "SAVE_FOR_FIRST_CAR");
        complete(p, 2, "EARN_ACT1_INCOME", "3 hours");
        complete(p, 3, "COMPLETE_FIRST_RACE", "1 hour");
        assertThat(story.get(p).currentStep()).isEqualTo("RECEIVE_FIRST_VEHICLE");
    }

    @Test
    void furnitureIsNoLongerRequiredAndParkedPlayersMove() {
        UUID p = player(0);
        park(p, 4, "PLACE_FIRST_FURNITURE");
        complete(p, 3, "RECEIVE_FIRST_VEHICLE", "2 hours");
        complete(p, 4, "CONSULT_REALTOR", "1 hour");
        complete(p, 4, "BUY_FIRST_HOME", "1 hour");
        assertThat(story.get(p).currentStep()).isEqualTo("REPAY_STORY_LOAN");

        UUID q = player(0);
        park(q, 4, "PLACE_FIRST_FURNITURE");
        complete(q, 3, "RECEIVE_FIRST_VEHICLE", "2 hours");
        complete(q, 4, "REPAY_STORY_LOAN", "1 hour");
        assertThat(story.get(q).currentStep()).isEqualTo("SETTLE_UPKEEP");
    }

    @Test
    void upkeepIsServerPricedOncePerWeekAndStoryNeedsRemainingBalance() {
        UUID p = player(500);
        park(p, 4, "SETTLE_UPKEEP");
        complete(p, 3, "RECEIVE_FIRST_VEHICLE", "2 hours");
        complete(p, 4, "REPAY_STORY_LOAN", "1 hour");
        Instant now = Instant.now();

        assertThatThrownBy(() -> settle(p, "u1", now)).isInstanceOf(ApiProblem.class).hasMessageContaining("유지비를 낼");

        own(p, null, "STUDIO");
        vehicle(p);
        var bill = upkeep.bill(p, now);
        assertThat(bill.homeAmount()).isEqualTo(80);
        assertThat(bill.vehicleAmount()).isEqualTo(60);
        assertThat(story.get(p).stepProgress().target()).isEqualTo(140 + 300);

        // 잔액 500 → 낸 뒤 360 (300 이상) → 다음 단계
        var first = settle(p, "u2", now);
        assertThat(first.body().get("total").longValue()).isEqualTo(140);
        assertThat(balance(p)).isEqualTo(360);
        // 같은 키 재전송 = 저장된 응답, 두 번 빼지 않는다
        assertThat(settle(p, "u2", now).body().get("settlementId").toString()).isEqualTo(first.body().get("settlementId").toString());
        assertThat(balance(p)).isEqualTo(360);
        // 같은 주 다른 키 = 409
        assertThatThrownBy(() -> settle(p, "u3", now)).isInstanceOf(ApiProblem.class).hasMessageContaining("이번 주");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='UPKEEP_PAYMENT'",
                Integer.class, p)).isOne();
        assertThat(story.get(p).currentStep()).isEqualTo("BUILD_NPC_AFFECTION");

        // 다음 주에는 다시 낼 수 있다
        settle(p, "u4", now.plus(Duration.ofDays(7)));
        assertThat(balance(p)).isEqualTo(220);
    }

    @Test
    void upkeepLeavingTooLittleBalanceDoesNotAdvance() {
        UUID p = player(200);
        park(p, 4, "SETTLE_UPKEEP");
        complete(p, 4, "REPAY_STORY_LOAN", "1 hour");
        own(p, null, "STUDIO");
        settle(p, "low", Instant.now()); // 200 → 120 (< 300)
        var parked = story.get(p);
        assertThat(parked.currentStep()).isEqualTo("SETTLE_UPKEEP");
        assertThat(parked.stepProgress().settled()).isTrue();
        assertThat(parked.stepProgress().target()).as("이미 냈으면 남길 잔액만 목표").isEqualTo(300);
        assertThatThrownBy(() -> settle(player(10), "none", Instant.now())).isInstanceOf(ApiProblem.class);

        // 먼저 내고 나중에 벌어도 된다 (1102): 120 + 170 = 290 (< 300) 아직, + 10 = 300 이면 완료 — 다음 주까지 기다리지 않음
        coins(p, "QUEST_REWARD", 170, "0 seconds");
        assertThat(story.get(p).currentStep()).isEqualTo("SETTLE_UPKEEP");
        coins(p, "QUEST_REWARD", 10, "0 seconds");
        assertThat(story.get(p).currentStep()).isEqualTo("BUILD_NPC_AFFECTION");
        assertThat(jdbc.queryForObject("SELECT evidence_json->>'verifiedBy' FROM main_story_step_completions WHERE player_id=? AND step_code='SETTLE_UPKEEP'",
                String.class, p)).isEqualTo("upkeep_then_balance");
    }

    @Test
    void earningFirstWithoutPayingUpkeepDoesNotAdvance() {
        UUID p = player(1000);
        park(p, 4, "SETTLE_UPKEEP");
        complete(p, 4, "REPAY_STORY_LOAN", "1 hour");
        own(p, null, "STUDIO");
        assertThat(story.get(p).currentStep()).as("유지비를 안 냈으면 잔액이 많아도 그대로").isEqualTo("SETTLE_UPKEEP");
        assertThat(story.get(p).stepProgress().target()).isEqualTo(80 + 300);
    }

    @Test
    void premiumApartmentNeedsOwnershipNoOverdueLoanAndPremiumUpkeep() {
        UUID p = player(5_000);
        assertThat(longGoals.premiumApartment(p).met()).isFalse();
        UUID asset = own(p, "APARTMENT", "PENTHOUSE");
        var owned = longGoals.premiumApartment(p);
        assertThat(owned.owned()).isTrue();
        assertThat(owned.upkeepSettled()).isFalse();

        settle(p, "premium", Instant.now());
        assertThat(jdbc.queryForObject("SELECT premium_apartment FROM upkeep_settlements WHERE player_id=?", Boolean.class, p)).isTrue();
        assertThat(longGoals.premiumApartment(p).met()).isTrue();

        // 만기 지난 대출이 있으면 미충족
        jdbc.update("""
                INSERT INTO loans(id,player_id,kind,collateral_asset_id,principal,principal_left,interest_left,daily_rate_bps,
                                  accrued_until,due_at,foreclose_at,business_operation_id,created_at)
                VALUES (?,?,'MORTGAGE',?,1000,1000,0,100,now(),now()-interval '1 day',now()+interval '1 day',?,now()-interval '10 days')
                """, UUID.randomUUID(), p, asset, operation(p, "LOAN_MORTGAGE"));
        var overdue = longGoals.premiumApartment(p);
        assertThat(overdue.noOverdueLoan()).isFalse();
        assertThat(overdue.met()).isFalse();

        var goals = longGoals.of(p);
        assertThat(goals.racingMastery().maxLevel()).isEqualTo(15);
        assertThat(goals.racingMastery().met()).isFalse();
        assertThat(goals.netWorth().loans()).isEqualTo(1_000);
    }

    // ---------------------------------------------------------------- helpers

    private com.ssafy.seoulisland.mvp.BusinessOperations.Result settle(UUID p, String key, Instant now) {
        return tx.execute(s -> upkeep.settle(p, key + "-" + p.toString().substring(0, 8), now));
    }

    private UUID player(long coins) {
        UUID account = UUID.randomUUID(), id = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,?)", id, account, "s5" + id.toString().substring(0, 8), coins);
        return id;
    }

    private void park(UUID p, int chapter, String step) {
        story.enrollNewAccount(p);
        jdbc.update("UPDATE main_story_progress SET current_chapter=?,max_reached_chapter=?,current_step=?,started_at=now()-interval '5 hours' WHERE player_id=?",
                chapter, chapter, step, p);
    }

    private void complete(UUID p, int chapter, String step, String age) {
        jdbc.update("""
                INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,completed_at)
                VALUES (?,1,?,?,now()-(?::interval)) ON CONFLICT DO NOTHING
                """, p, chapter, step, age);
    }

    private void coins(UUID p, String reason, long amount, String age) {
        long balance = jdbc.queryForObject("UPDATE players SET coin_balance=GREATEST(0,coin_balance+?) WHERE id=? RETURNING coin_balance",
                Long.class, amount, p);
        jdbc.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,created_at) VALUES (?,?,?,?,?,now()-(?::interval))",
                UUID.randomUUID(), p, amount, balance, reason, age);
    }

    private long balance(UUID p) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, p);
    }

    /** 아무도 갖지 않은 그 등급 · 공간의 매물 하나를 준다. */
    private UUID own(UUID p, String propertyClass, String type) {
        UUID parcel = jdbc.queryForObject("""
                SELECT pp.id FROM property_parcels pp
                 WHERE (pp.property_class=? OR (CAST(? AS varchar) IS NULL AND pp.property_class NOT IN ('FARM','FARMLAND','SHOP','LAND','APARTMENT')))
                   AND pp.property_type=?
                   AND NOT EXISTS (SELECT 1 FROM property_instances pi WHERE pi.parcel_id=pp.id AND pi.released_at IS NULL)
                 ORDER BY random() LIMIT 1
                """, UUID.class, propertyClass, propertyClass, type);
        UUID asset = UUID.randomUUID();
        jdbc.update("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES (?,'PROPERTY',?,'ACTIVE')", asset, p);
        jdbc.update("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price,income_calculated_at) VALUES (?,?,?,1000,now())",
                asset, parcel, type);
        return asset;
    }

    private void vehicle(UUID p) {
        jdbc.update("INSERT INTO player_vehicle_models(player_id,model_code,price_paid,business_operation_id) VALUES (?,?,?,?)",
                p, "kei-common", 800, operation(p, "VEHICLE_MODEL_BUY"));
    }

    private UUID operation(UUID p, String type) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES (?,?,?,?,?,'COMMITTED')",
                id, p, type, id.toString(), "0".repeat(64));
        return id;
    }
}
