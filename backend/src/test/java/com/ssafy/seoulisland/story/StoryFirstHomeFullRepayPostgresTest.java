package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

/** 11번 4-c bps 10000 (설계 D4 "다 갚기"): PAID 만 통과. 최소 대출 설정도 함께 본다. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = { "app.story.first-home-repay-bps=10000", "app.story.first-home-min-loan=200", "app.story.upkeep-keep-balance=300" })
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
class StoryFirstHomeFullRepayPostgresTest extends StoryPacingFixture {

    // Value: protects=bps 10000 = 다 갚기; fails_when=원금 99.9% 상환으로 통과하거나 PAID 인데 막힘; why_new=4-c repay bps; seam=reconcile; no_claim=-
    @Test
    void only_a_paid_loan_passes() throws Exception {
        User u = new User();
        String loan = u.buyFirstHomeWithLoan(2000, 1000);
        accrueDays(loan, 1); // 이자 10냥
        u.coins(2000);
        u.repay(loan, 1000, "most", 201); // 이자 10 + 원금 990
        var snap = u.snapshot();
        assertThat(snap.path("currentStep").asText()).isEqualTo("REPAY_STORY_LOAN");
        assertThat(snap.path("stepProgress").path("current").asLong()).isEqualTo(990);
        assertThat(snap.path("stepProgress").path("target").asLong()).isEqualTo(1000);

        var last = u.repay(loan, 10_000, "rest", 201); // 갚을 돈까지만 빠진다
        assertThat(last.path("paid").asLong()).isEqualTo(10);
        assertThat(last.path("loan").path("status").asText()).isEqualTo("PAID");
        assertThat(u.step()).isEqualTo("DECORATE_FIRST_HOME");
        assertThat(u.completions("REPAY_STORY_LOAN")).isOne();
        u.noDuplicateRewardsAndLedgerHolds();
    }

    @Test
    void min_loan_setting_is_applied() throws Exception {
        User u = new User();
        u.atBuyFirstHome();
        u.coins(3000);
        u.call("POST", "/loans/mortgage", "small", Map.of("parcelId", parcel(1000), "loanAmount", 150), 201);
        assertThat(u.step()).as("200 미만은 스토리 구매 아님").isEqualTo("BUY_FIRST_HOME");
        u.call("POST", "/loans/mortgage", "enough", Map.of("parcelId", parcel(1000), "loanAmount", 200), 201);
        assertThat(u.step()).isEqualTo("REPAY_STORY_LOAN");
    }
}
