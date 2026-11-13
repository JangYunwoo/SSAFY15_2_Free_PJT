package com.ssafy.seoulisland.casino.marble;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Deque;
import java.util.List;
import java.util.Random;
import java.util.UUID;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

/** 동글마블 규칙 · 상태 전이 · 냥 보존 (메모리) */
class MarbleGameTest {
    static final long STAKE = 5_000;

    /** 정해 둔 값을 차례로 돌려주는 난수 (없으면 0 → 주사위 1 · 1 · 1 = 3칸) */
    static final class Script extends Random {
        final Deque<Integer> next = new ArrayDeque<>();
        Script(Integer... values) { next.addAll(Arrays.asList(values)); }
        @Override public int nextInt(int bound) { Integer v = next.poll(); return v == null ? 0 : v % bound; }
    }

    static MarbleGame game(int players, int rounds, Random rnd) {
        return new MarbleGame(IntStream.range(0, players).mapToObj(i -> UUID.randomUUID()).toList(),
                IntStream.range(0, players).mapToObj(i -> "주민" + (i + 1)).toList(), STAKE, rounds, 0, rnd);
    }
    /** 마감을 지난 것으로 보고 한 단계 진행 */
    static void step(MarbleGame g, Random rnd) { g.deadline = 0; g.tick(1, rnd, id -> true); }
    /** 지금 라운드를 버리고 다음 라운드를 굴린다 (말 위치 · 소유권을 직접 놓은 뒤) */
    static void reroll(MarbleGame g, Random rnd) { g.phase = "result"; step(g, rnd); }
    static UUID id(MarbleGame g, int i) { return g.players.get(i).id; }

    @Test void rulesScaleWithStakeAndStayWholeNumbers() {
        assertThat(MarbleRules.price(1, 5_000)).isEqualTo(600);
        assertThat(MarbleRules.price(15, 5_000)).isEqualTo(1_400);
        assertThat(MarbleRules.price(15, 10_000)).isEqualTo(2_800);
        assertThat(MarbleRules.buildCost(15, 5_000, 0)).isEqualTo(700);
        assertThat(MarbleRules.buildCost(15, 5_000, 1)).isEqualTo(1_400);
        assertThat(MarbleRules.toll(15, 5_000, 0, false, false)).isEqualTo(280);
        assertThat(MarbleRules.toll(15, 5_000, 1, false, false)).isEqualTo(560);
        assertThat(MarbleRules.toll(15, 5_000, 2, true, true)).isEqualTo(280 * 4 * 3); // 빌딩 4배 × 독점 1.5 × 피버 2
        assertThat(MarbleRules.vaultFee(3_000)).isEqualTo(60);
        assertThat(MarbleRules.jackpotCap(3_000)).isEqualTo(300);
        for (long stake = MarbleRules.MIN_STAKE; stake <= MarbleRules.MAX_STAKE; stake += MarbleRules.STAKE_STEP)
            for (int t = 0; t < MarbleRules.TILES; t++) { // 어떤 베팅액에서도 나머지가 버려지지 않는다
                long price = MarbleRules.price(t, stake);
                assertThat(price * 5_000).isEqualTo(MarbleRules.BOARD.get(t).basePrice() * stake);
                assertThat(price % 10).isZero();
                assertThat(MarbleRules.toll(t, stake, 0, true, false) * 10).isEqualTo(price * 3);
            }
    }

    @Test void feverCoversTheLastFifthOfTheRounds() {
        assertThat(List.of(5, 10, 15, 20, 30).stream().map(MarbleRules::feverRounds)).containsExactly(1, 2, 3, 4, 6);
        assertThat(MarbleRules.feverRounds(7)).isEqualTo(2);
        assertThat(MarbleRules.fever(12, 15)).isFalse();
        assertThat(MarbleRules.fever(13, 15)).isTrue();
        assertThat(MarbleRules.fever(5, 5)).isTrue();
        assertThat(MarbleRules.fever(4, 5)).isFalse();
    }

    @Test void settingsOutsideTheLimitsAreRejected() {
        MarbleRules.validate(2, 5, 1_000);
        MarbleRules.validate(4, 30, 100_000);
        assertThatThrownBy(() -> MarbleRules.validate(1, 15, 5_000)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> MarbleRules.validate(5, 15, 5_000)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> MarbleRules.validate(4, 4, 5_000)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> MarbleRules.validate(4, 31, 5_000)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> MarbleRules.validate(4, 15, 500)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> MarbleRules.validate(4, 15, 5_500)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> MarbleRules.validate(4, 15, 101_000)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test void sameLotBoughtByTwoGoesToThePriorityPlayerAndTheOtherPaysNothing() {
        Script rnd = new Script();
        MarbleGame g = game(2, 5, rnd); // 둘 다 3칸 → 성수(800냥)
        assertThat(g.players).allMatch(p -> p.pos == 3);
        assertThat(g.order()).containsExactly(0, 1);
        step(g, rnd);
        assertThat(g.phase).isEqualTo("choice");
        g.choose(id(g, 1), 1, "buy");
        g.choose(id(g, 0), 1, "buy");
        g.choose(id(g, 0), 1, "buy"); // 같은 요청 재전송
        assertThatThrownBy(() -> g.choose(id(g, 0), 1, "pass")).isInstanceOf(IllegalArgumentException.class);
        g.tick(1, rnd, x -> true); // 모두 골랐으니 마감 전이라도 처리
        assertThat(g.phase).isEqualTo("result");
        assertThat(g.lots[3].owner).isZero();
        assertThat(g.lots[3].deposit).isEqualTo(800);
        assertThat(g.players.get(0).cash).isEqualTo(4_200);
        assertThat(g.players.get(1).cash).isEqualTo(5_000); // 실패한 사람: 차감 없음 · 뒤늦은 통행료 없음
        assertThatThrownBy(() -> g.choose(id(g, 1), 1, "buy")).isInstanceOf(IllegalArgumentException.class); // 마감 뒤 요청
        step(g, rnd);
        assertThat(g.round).isEqualTo(2);
        assertThat(g.order()).containsExactly(1, 0); // 우선순위는 라운드마다 한 자리씩
    }

    @Test void noInputMeansNoPurchaseAndPlainToll() {
        Script rnd = new Script();
        MarbleGame g = game(2, 5, rnd);
        step(g, rnd); step(g, rnd); // 선택 없이 마감
        assertThat(g.lots[3].owner).isEqualTo(-1);
        assertThat(g.players).allMatch(p -> p.cash == 5_000);
    }

    @Test void movementWrapsAroundTheSixteenTiles() {
        Script rnd = new Script(0, 5, 5, 5, 5, 5, 5); // 6 · 6 · 6 = 18칸
        MarbleGame g = game(2, 5, rnd);
        assertThat(g.players).allMatch(p -> p.pos == 2);
        g.players.get(0).pos = 15;
        reroll(g, new Script()); // 3칸
        assertThat(g.players.get(0).pos).isEqualTo(2);
    }

    @Test void upgradeIsOneLevelPerVisitAndAddsToTheDeposit() {
        Script rnd = new Script();
        MarbleGame g = game(2, 10, rnd);
        g.lots[3].owner = 0; g.lots[3].deposit = 800; g.players.get(0).cash -= 800;
        g.players.get(0).pos = 0; g.players.get(1).pos = 1; // 1번은 한강 쉼터로
        reroll(g, rnd);
        step(g, rnd);
        g.choose(id(g, 0), g.round, "build");
        g.tick(1, rnd, x -> true);
        assertThat(g.lots[3].level).isEqualTo(1);
        assertThat(g.lots[3].deposit).isEqualTo(1_200);
        assertThat(g.players.get(0).cash).isEqualTo(5_000 - 800 - 400);
    }

    @Test void stealCostsTollPlusFeeGoesToTheOwnerAndMovesTheDepositOnSuccess() {
        Script rnd = new Script();
        MarbleGame g = game(2, 10, rnd);
        g.lots[3].owner = 0; g.lots[3].deposit = 800; g.players.get(0).cash -= 800;
        g.players.get(0).pos = 1; g.players.get(1).pos = 0;
        rnd.next.addAll(List.of(0, 0, 0, 0, 0, 0, 14)); // 주사위 6개 뒤 강탈 판정 14 (< 15 = 방어해도 성공)
        reroll(g, rnd);
        MarbleGame.Offer offer = g.players.get(1).offer;
        assertThat(offer.toll()).isEqualTo(160);
        assertThat(offer.stealCost()).isEqualTo(160 + 160);
        assertThat(offer.canSteal()).isTrue();
        step(g, rnd);
        g.choose(id(g, 1), g.round, "steal");
        g.tick(1, rnd, x -> true);
        assertThat(g.phase).isEqualTo("defense");
        assertThatThrownBy(() -> g.defend(id(g, 1), g.round, true)).isInstanceOf(IllegalArgumentException.class); // 공격자는 방어권 대상이 아님
        g.defend(id(g, 0), g.round, true);
        g.defend(id(g, 0), g.round, true); // 재전송
        assertThatThrownBy(() -> g.defend(id(g, 0), g.round, false)).isInstanceOf(IllegalArgumentException.class);
        g.tick(1, rnd, x -> true);
        assertThat(g.lots[3].owner).isEqualTo(1);
        assertThat(g.lots[3].deposit).isEqualTo(800); // 예치금 귀속도 함께 이전
        assertThat(g.lots[3].stealTried).isTrue();
        assertThat(g.players.get(1).cash).isEqualTo(5_000 - 320);
        assertThat(g.players.get(0).cash).isEqualTo(5_000 - 800 + 320);
        assertThat(g.players.get(1).steals).isEqualTo(1);
        assertThat(g.players.get(0).defense).isZero(); // 한 번만 소모
    }

    @Test void failedStealKeepsTheOwnerAndALotCanBeTriedOnlyOnce() {
        Script rnd = new Script();
        MarbleGame g = game(2, 10, rnd);
        g.lots[3].owner = 0; g.lots[3].deposit = 800; g.players.get(0).cash -= 800; g.players.get(0).defense = 0;
        g.players.get(0).pos = 1; g.players.get(1).pos = 0;
        rnd.next.addAll(List.of(0, 0, 0, 0, 0, 0, 30)); // 30 은 30% 밖
        reroll(g, rnd); step(g, rnd);
        g.choose(id(g, 1), g.round, "steal");
        g.tick(1, rnd, x -> true);
        assertThat(g.phase).isEqualTo("result"); // 방어권이 없으면 묻지 않는다
        assertThat(g.lots[3].owner).isZero();
        assertThat(g.players.get(1).steals).isEqualTo(1);
        g.players.get(0).pos = 1; g.players.get(1).pos = 0;
        reroll(g, rnd);
        assertThat(g.players.get(1).offer.canSteal()).isFalse();
        step(g, rnd); // 고를 것이 없으니 바로 통행료
        assertThat(g.phase).isEqualTo("result");
    }

    @Test void twoStealsOnOneLotOnlyTheFirstCountsAndTheOtherPaysPlainToll() {
        Script rnd = new Script();
        MarbleGame g = game(3, 10, rnd);
        g.lots[3].owner = 0; g.lots[3].deposit = 800; g.players.get(0).cash -= 800; g.players.get(0).defense = 0;
        g.players.get(0).pos = 1; g.players.get(1).pos = 0; g.players.get(2).pos = 0;
        rnd.next.addAll(List.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 99));
        reroll(g, rnd); step(g, rnd);
        List<Integer> order = g.order().stream().filter(i -> i != 0).toList();
        g.choose(id(g, 1), g.round, "steal"); g.choose(id(g, 2), g.round, "steal");
        g.tick(1, rnd, x -> true);
        MarbleGame.Player firstInOrder = g.players.get(order.get(0)), late = g.players.get(order.get(1));
        assertThat(firstInOrder.steals).isEqualTo(1);
        assertThat(firstInOrder.cash).isEqualTo(5_000 - 320);
        assertThat(late.steals).isEqualTo(2); // 성립하지 않은 강탈: 횟수 · 추가 비용 없음
        assertThat(late.cash).isEqualTo(5_000 - 160);
        g.check();
    }

    @Test void shortOfCashLiquidatesTheCheapestLotThenPaysWhatIsLeftAndGoesBankrupt() {
        Script rnd = new Script();
        MarbleGame g = game(2, 10, rnd);
        // 0번: 압구정 빌딩 독점 (통행료 1,400 × 20% × 4 × 1.5 = 1,680) · 1번: 망원 600 + 현금 500
        g.lots[13].owner = 0; g.lots[13].deposit = 1_400; g.lots[15].owner = 0; g.lots[15].level = 2; g.lots[15].deposit = 3_500;
        g.lots[1].owner = 1; g.lots[1].deposit = 600;
        g.players.get(1).cash = 500; g.players.get(0).cash = 10_000 - 4_900 - 600 - 500;
        g.check();
        g.players.get(1).pos = 12; g.players.get(0).pos = 1;
        reroll(g, rnd);
        assertThat(g.players.get(1).offer.toll()).isEqualTo(1_680);
        assertThat(g.players.get(1).offer.canSteal()).isFalse(); // 비용을 마련할 수 없으면 선택 불가
        step(g, rnd);
        assertThat(g.lots[1].owner).isEqualTo(-1); // 청산
        assertThat(g.players.get(1).cash).isZero();
        assertThat(g.players.get(1).bankrupt).isTrue();
        assertThat(g.players.get(0).cash).isEqualTo(4_000 + 1_100); // 가진 만큼만 받는다
        step(g, rnd); // 생존자 1명 → 종료
        assertThat(g.phase).isEqualTo("finished");
        assertThat(g.payouts).containsExactly(10_000, 0);
    }

    @Test void cashAtZeroAloneIsNotBankruptcy() {
        Script rnd = new Script();
        MarbleGame g = game(2, 10, rnd);
        g.players.get(1).cash = 0; g.players.get(0).cash = 10_000;
        g.players.get(0).pos = 1; g.players.get(1).pos = 1; // 둘 다 한강 쉼터
        reroll(g, rnd); step(g, rnd);
        assertThat(g.players.get(1).bankrupt).isFalse();
    }

    @Test void vaultFeeAndJackpotOnlyMoveRealMoney() {
        Script rnd = new Script();
        MarbleGame g = game(2, 10, rnd);
        g.players.get(0).pos = 9; g.players.get(1).pos = 5; // 0번 금고 적립(12) · 1번 잭팟(8)
        reroll(g, rnd); step(g, rnd); // 잭팟 추첨 0 = 당첨
        // 이번 라운드 순서에 따라 금고가 먼저 차 있을 수도, 비어 있을 수도 있다. 어느 쪽이든 없는 돈은 나가지 않는다
        long vaultFee = MarbleRules.vaultFee(STAKE);
        assertThat(g.vault + g.players.get(1).cash - 5_000).isEqualTo(vaultFee);
        assertThat(g.players.get(0).cash).isEqualTo(5_000 - vaultFee);
        g.check();
    }

    @Test void jackpotPaysAtMostTheCapAndNeverMoreThanTheVault() {
        Script rnd = new Script();
        MarbleGame g = game(2, 10, rnd);
        g.vault = 2_000; g.players.get(0).cash -= 2_000;
        g.players.get(0).pos = 1; g.players.get(1).pos = 5;
        reroll(g, rnd); step(g, rnd);
        assertThat(g.players.get(1).cash).isEqualTo(5_000 + MarbleRules.jackpotCap(STAKE));
        assertThat(g.vault).isEqualTo(2_000 - 500);
    }

    @Test void eventMoveDoesNotTriggerTheNewTile() {
        Script rnd = new Script();
        MarbleGame g = game(2, 10, rnd);
        g.lots[7].owner = 1; g.lots[7].deposit = 1_000; g.players.get(1).cash -= 1_000;
        g.players.get(0).pos = 3; g.players.get(1).pos = 1; // 0번 이벤트(6) · 1번 쉼터
        rnd.next.addAll(List.of(0, 0, 0, 0, 0, 0, 2, 0)); // 이벤트 2 = 이동, 1칸 → 익선(7, 남의 땅)
        reroll(g, rnd); step(g, rnd);
        assertThat(g.players.get(0).pos).isEqualTo(7);
        assertThat(g.players.get(0).cash).isEqualTo(5_000); // 통행료 없음
        assertThat(g.phase).isEqualTo("result");
    }

    @Test void tollPassSkipsExactlyOneToll() {
        Script rnd = new Script();
        MarbleGame g = game(2, 10, rnd);
        g.lots[3].owner = 0; g.lots[3].deposit = 800; g.players.get(0).cash -= 800;
        g.players.get(1).tollPass = true;
        for (int k = 0; k < 2; k++) {
            g.players.get(0).pos = 1; g.players.get(1).pos = 0;
            reroll(g, rnd); step(g, rnd);
            if ("choice".equals(g.phase)) step(g, rnd);
            assertThat(g.players.get(1).cash).isEqualTo(k == 0 ? 5_000 : 5_000 - 160);
        }
    }

    @Test void vaultLeftoverIsSplitAmongSurvivorsWithTheRemainderBySeat() {
        MarbleGame g = game(3, 5, new Script());
        g.vault = 100; g.players.get(0).cash -= 100;
        assertThat(g.values()).containsExactly(4_900 + 34, 5_000 + 33, 5_000 + 33);
        g.players.get(0).bankrupt = true;
        assertThat(g.values()).containsExactly(4_900, 5_050, 5_050);
    }

    /** 아무 선택이나 하는 경기를 끝까지 돌려도 매 단계 합이 맞고, 마지막 지급 합 = 처음 예치 합 */
    @Test void randomGamesNeverCreateOrLoseMoney() {
        int bankruptcies = 0, steals = 0, early = 0, games = 0;
        for (int players = 2; players <= 4; players++) for (int rounds : new int[] { 5, 15, 30 }) for (long seed = 0; seed < 150; seed++) {
            Random rnd = new Random(seed * 31 + players * 7 + rounds);
            MarbleGame g = game(players, rounds, rnd);
            int guard = 0;
            while (!"finished".equals(g.phase)) {
                assertThat(guard++).isLessThan(400);
                if ("choice".equals(g.phase)) for (MarbleGame.Player p : g.players) if (g.needsChoice(p) && rnd.nextInt(4) > 0) {
                    String kind = p.offer.kind();
                    g.choose(p.id, g.round, "toll".equals(kind) ? "steal" : rnd.nextInt(5) == 0 ? "pass" : kind);
                }
                if ("defense".equals(g.phase)) for (int i = 0; i < players; i++) if (g.defenseAsk(i) != null) g.defend(g.players.get(i).id, g.round, rnd.nextBoolean());
                step(g, rnd);
                g.check();
            }
            assertThat(Arrays.stream(g.payouts).sum()).isEqualTo(STAKE * players);
            assertThat(Arrays.stream(g.payouts).allMatch(v -> v >= 0)).isTrue();
            assertThat(g.players).allMatch(p -> p.steals >= 0 && p.defense >= 0);
            games++; if (g.round < rounds) early++;
            bankruptcies += g.players.stream().filter(p -> p.bankrupt).count();
            steals += g.players.stream().mapToInt(p -> MarbleRules.STEALS - p.steals).sum();
        }
        System.out.printf("marble fuzz: %d games, bankruptcies=%d, early ends=%d, steals used=%d%n", games, bankruptcies, early, steals);
    }
}
