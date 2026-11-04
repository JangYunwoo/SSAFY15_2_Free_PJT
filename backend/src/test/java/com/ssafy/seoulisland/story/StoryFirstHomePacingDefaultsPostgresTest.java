package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

/** 11번 4-c 코드 기본값 = 예전 동작: 1냥(이자만이어도) 상환이면 4장 통과, 프리미엄 아파트는 기한 지난 대출만 막는다. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "app.story.upkeep-keep-balance=300")
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
class StoryFirstHomePacingDefaultsPostgresTest extends StoryPacingFixture {

    // Value: protects=기본값 = 예전 동작 (롤백 경로); fails_when=bps 0 에서 1냥 상환이 막힘; why_new=4-c default; seam=reconcile; no_claim=-
    @Test
    void one_coin_repayment_still_passes_by_default() throws Exception {
        User u = new User();
        String loan = u.buyFirstHomeWithLoan(2000, 1000);
        assertThat(u.snapshot().path("stepProgress").isNull()).as("예전 규칙엔 숫자 카드 없음").isTrue();
        u.coins(100);
        u.repay(loan, 1, "one", 201);
        assertThat(u.step()).isEqualTo("DECORATE_FIRST_HOME");
        assertThat(u.completions("REPAY_STORY_LOAN")).isOne();
        u.noDuplicateRewardsAndLedgerHolds();
    }

    @Test
    void interest_only_repayment_still_passes_by_default() throws Exception {
        User u = new User();
        String loan = u.buyFirstHomeWithLoan(2000, 1000);
        accrueDays(loan, 1);
        u.coins(100);
        assertThat(u.repay(loan, 10, "interest", 201).path("principalPaid").asLong()).isZero();
        assertThat(u.step()).isEqualTo("DECORATE_FIRST_HOME");
    }

    @Test
    void loans_below_the_minimum_are_not_a_story_purchase() throws Exception {
        User u = new User();
        u.atBuyFirstHome();
        u.coins(2000);
        u.call("POST", "/loans/mortgage", "small", java.util.Map.of("parcelId", parcel(1000), "loanAmount", 99), 201);
        assertThat(u.step()).isEqualTo("BUY_FIRST_HOME");
    }

    // Value: protects=기본값 = 예전 동작; fails_when=premium 플래그 꺼진 채 담보 대출로 미충족; why_new=4-c default; seam=LongGoalService; no_claim=-
    @Test
    void premium_with_a_collateral_loan_still_counts_by_default() throws Exception {
        User u = new User();
        UUID asset = ownPenthouse(u.player);
        premiumUpkeepSettled(u.player);
        collateralLoan(u.player, asset, 6160);
        var goal = longGoals.premiumApartment(u.player);
        assertThat(goal.noCollateralLoan()).as("정보로는 보여 준다").isFalse();
        assertThat(goal.met()).isTrue();
    }
}
