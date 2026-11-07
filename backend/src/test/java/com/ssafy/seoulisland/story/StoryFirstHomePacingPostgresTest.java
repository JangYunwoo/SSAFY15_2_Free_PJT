package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 11번 4-c 제안 값 (운영 권장): 프리미엄 아파트는 담보 대출 없이. 남의 대출을 갚아 목표를 채우지 못한다.
 * 옛 4장 첫 집 대출 상환 단계 테스트는 스토리 진행과 함께 지웠다 (2026-11-06).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.story.premium-requires-no-loan=true")
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
class StoryFirstHomePacingPostgresTest extends StoryPacingFixture {

    // Value: protects=11번 #15 펜트하우스 대출로 장기 목표 달성; fails_when=담보 대출 낀 채 met 이거나 다 갚아도 미충족; why_new=4-c premium flag; seam=LongGoalService; no_claim=prices
    @Test
    void premium_apartment_needs_no_collateral_loan_when_enabled() throws Exception {
        User u = new User();
        UUID asset = ownPenthouse(u.player);
        premiumUpkeepSettled(u.player);
        assertThat(longGoals.premiumApartment(u.player).met()).isTrue();
        assertThat(longGoals.premiumApartment(u.player).noCollateralLoan()).isTrue();

        UUID loan = collateralLoan(u.player, asset, 6160);
        var withLoan = longGoals.premiumApartment(u.player);
        assertThat(withLoan.owned()).isTrue();
        assertThat(withLoan.noOverdueLoan()).isTrue();
        assertThat(withLoan.noCollateralLoan()).isFalse();
        assertThat(withLoan.met()).as("담보 대출이 걸려 있으면 미충족").isFalse();
        var api = u.call("GET", "/me/main-story/long-goals", null, null, 200).path("premiumApartment");
        assertThat(api.path("noCollateralLoan").asBoolean()).isFalse();
        assertThat(api.path("met").asBoolean()).isFalse();

        // 남이 갚으려 하면 404, 그대로 미충족
        User other = new User();
        other.coins(10_000);
        other.repay(loan.toString(), 6160, "other-pay", 404);
        assertThat(longGoals.premiumApartment(u.player).met()).isFalse();

        // 다 갚으면 충족
        u.coins(10_000);
        u.repay(loan.toString(), 6160, "pay-all", 201);
        var repaid = longGoals.premiumApartment(u.player);
        assertThat(repaid.noCollateralLoan()).isTrue();
        assertThat(repaid.met()).isTrue();
        u.noDuplicateRewardsAndLedgerHolds();
    }
}
