package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

/** 11번 4-c 코드 기본값 = 예전 동작: 프리미엄 아파트는 기한 지난 대출만 막는다. (옛 4장 첫 집 상환 단계 테스트는 스토리 진행과 함께 지웠다 · 2026-11-06) */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
class StoryFirstHomePacingDefaultsPostgresTest extends StoryPacingFixture {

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
