package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 11번 4-c 제안 값 (운영 권장): 첫 집 대출 원금 50% 상환 + 프리미엄 아파트는 담보 대출 없이.
 * 원금 상환만 세고 이자는 세지 않는다. 화면이 보낸 값 · 남의 대출 · 동시 요청으로 단계를 넘기지 못한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = { "app.story.first-home-repay-bps=5000", "app.story.premium-requires-no-loan=true",
                "app.story.upkeep-keep-balance=300" })
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
class StoryFirstHomePacingPostgresTest extends StoryPacingFixture {

    // Value: protects=11번 #16 1냥만 갚고 4장 통과; fails_when=원금 49% 상환으로 통과하거나 50% 에서 막힘; why_new=4-c repay bps; seam=LoanService.repay+reconcile; no_claim=UI
    @Test
    void half_of_the_principal_must_be_repaid() throws Exception {
        User u = new User();
        String loan = u.buyFirstHomeWithLoan(2000, 1000);

        var progress = u.snapshot().path("stepProgress");
        assertThat(progress.path("step").asText()).isEqualTo("REPAY_STORY_LOAN");
        assertThat(progress.path("current").asLong()).isZero();
        assertThat(progress.path("target").asLong()).isEqualTo(500);
        assertThat(progress.path("settled").asBoolean()).isFalse();

        u.coins(1000);
        u.repay(loan, 1, "one", 201);
        assertThat(u.step()).as("1냥은 부족").isEqualTo("REPAY_STORY_LOAN");
        u.repay(loan, 489, "to49", 201);
        assertThat(principalLeft(loan)).isEqualTo(510);
        var at49 = u.snapshot();
        assertThat(at49.path("currentStep").asText()).as("49% 미통과").isEqualTo("REPAY_STORY_LOAN");
        assertThat(at49.path("stepProgress").path("current").asLong()).isEqualTo(490);

        u.repay(loan, 10, "to50", 201);
        assertThat(u.step()).as("50% 통과").isEqualTo("DECORATE_FIRST_HOME");
        assertThat(u.completions("REPAY_STORY_LOAN")).isOne();
        // 다시 조회해도 단계 · 보상은 한 번
        u.step(); u.step();
        assertThat(u.completions("REPAY_STORY_LOAN")).isOne();
        u.noDuplicateRewardsAndLedgerHolds();
    }

    // Value: protects=11번 #16 이자만 내고 원금 상환으로 치는 우회; fails_when=이자 지불이 원금 상환으로 집계됨; why_new=4-c principal-only rule; seam=LoanRules.split; no_claim=interest rates
    @Test
    void paying_only_interest_does_not_count() throws Exception {
        User u = new User();
        String loan = u.buyFirstHomeWithLoan(2000, 1000);
        accrueDays(loan, 1); // 하루 이자 1% = 10냥
        u.coins(1000);
        var paid = u.repay(loan, 10, "interest", 201);
        assertThat(paid.path("interestPaid").asLong()).isEqualTo(10);
        assertThat(paid.path("principalPaid").asLong()).isZero();
        var snap = u.snapshot();
        assertThat(snap.path("currentStep").asText()).isEqualTo("REPAY_STORY_LOAN");
        assertThat(snap.path("stepProgress").path("current").asLong()).isZero();
        u.noDuplicateRewardsAndLedgerHolds();
    }

    // Value: protects=4-c 위조 요청; fails_when=본문 진행 필드 · 음수 금액 · 남의 대출 상환으로 단계가 넘어감; why_new=new rule; seam=LoanController Repay; no_claim=-
    @Test
    void client_fields_and_other_players_loans_cannot_claim_the_step() throws Exception {
        User u = new User();
        String loan = u.buyFirstHomeWithLoan(2000, 1000);
        u.coins(1000);

        // 본문에 진행 · 원금 필드를 끼워도 400, 아무것도 바뀌지 않는다
        u.call("POST", "/loans/" + loan + "/repayments", "forge1", Map.of("amount", 1, "principalRepaid", 1000), 400);
        u.call("POST", "/loans/" + loan + "/repayments", "forge2", Map.of("amount", 1, "progress", 10_000, "step", "SETTLE_UPKEEP"), 400);
        u.call("POST", "/loans/" + loan + "/repayments", "forge3", Map.of("amount", 1, "playerId", UUID.randomUUID()), 400);
        u.repay(loan, -500, "negative", 400);
        u.repay(loan, 0, "zero", 400);
        assertThat(principalLeft(loan)).isEqualTo(1000);
        assertThat(u.step()).isEqualTo("REPAY_STORY_LOAN");

        // 남이 내 대출을 갚아도 404 + 내 진행 · 남의 잔액 그대로
        User other = new User();
        other.coins(5000);
        assertThat(other.repay(loan, 1000, "steal", 404).path("code").asText()).isEqualTo("LOAN_NOT_FOUND");
        assertThat(other.balance()).isEqualTo(5000);
        assertThat(principalLeft(loan)).isEqualTo(1000);
        assertThat(u.step()).isEqualTo("REPAY_STORY_LOAN");

        // 남의 대출을 내 대출처럼 갚아도: 남의 스토리 대출을 내가 다 갚으려 해도 404, 그 사람도 진행 없음
        other.atBuyFirstHome();
        String otherLoan = other.call("POST", "/loans/mortgage", "obuy", Map.of("parcelId", parcel(2000), "loanAmount", 1000), 201)
                .path("loan").path("loanId").asText();
        assertThat(other.step()).isEqualTo("REPAY_STORY_LOAN");
        u.repay(otherLoan, 1000, "pay-other", 404);
        assertThat(principalLeft(otherLoan)).isEqualTo(1000);
        assertThat(other.step()).isEqualTo("REPAY_STORY_LOAN");
        assertThat(u.step()).isEqualTo("REPAY_STORY_LOAN");

        // 같은 키 재전송은 한 번만 빠진다
        u.repay(loan, 300, "same", 201);
        u.repay(loan, 300, "same", 201);
        assertThat(principalLeft(loan)).isEqualTo(700);
        assertThat(u.step()).isEqualTo("REPAY_STORY_LOAN");
        u.noDuplicateRewardsAndLedgerHolds();
    }

    // Value: protects=4-c 동시 상환 · 조회; fails_when=단계가 두 번 넘어가거나 완료 기록 · 보상이 중복; why_new=new rule; seam=progress FOR UPDATE; no_claim=-
    @Test
    void concurrent_repayments_and_reads_advance_once() throws Exception {
        User u = new User();
        String loan = u.buyFirstHomeWithLoan(2000, 1000);
        u.coins(2000);
        u.repay(loan, 400, "first", 201);

        var pool = Executors.newFixedThreadPool(8);
        var start = new CountDownLatch(1);
        var futures = new ArrayList<Future<?>>();
        try {
            for (int i = 0; i < 4; i++) {
                String key = "race-" + i;
                futures.add(pool.submit(() -> { start.await(); return u.repay(loan, 100, key, 201); }));
                futures.add(pool.submit(() -> { start.await(); return u.snapshot(); }));
            }
            start.countDown();
            for (var f : futures) f.get(60, TimeUnit.SECONDS);
        } finally {
            pool.shutdownNow();
        }
        assertThat(principalLeft(loan)).isEqualTo(200);
        assertThat(u.step()).as("집 꾸미기 전이라 한 단계만").isEqualTo("DECORATE_FIRST_HOME");
        assertThat(u.completions("REPAY_STORY_LOAN")).isOne();
        assertThat(u.completions("DECORATE_FIRST_HOME")).isZero();
        u.noDuplicateRewardsAndLedgerHolds();
    }

    // Value: protects=이미 4장을 지난 계정; fails_when=새 규칙이 지난 계정을 되돌림; why_new=4-c rollout; seam=reconcile; no_claim=-
    @Test
    void accounts_past_the_repay_step_are_not_rolled_back() throws Exception {
        User past = new User();
        String loan = past.buyFirstHomeWithLoan(2000, 1000);
        past.coins(500);
        // 예전 규칙으로 1냥만 갚고 넘어간 계정 (상환 완료 기록이 있음)
        past.repay(loan, 1, "legacy-one", 201);
        past.complete(4, "REPAY_STORY_LOAN", "1 minute");
        db.sql("UPDATE main_story_progress SET current_step='DECORATE_FIRST_HOME' WHERE player_id=?").param(past.player).update();
        assertThat(past.step()).isEqualTo("DECORATE_FIRST_HOME");

        db.sql("UPDATE main_story_progress SET current_chapter=5,max_reached_chapter=5,current_step='FULFILL_NPC_COMMISSION' WHERE player_id=?")
                .param(past.player).update();
        assertThat(past.step()).isEqualTo("FULFILL_NPC_COMMISSION");
        assertThat(past.snapshot().path("currentChapter").asInt()).isEqualTo(5);
    }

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
