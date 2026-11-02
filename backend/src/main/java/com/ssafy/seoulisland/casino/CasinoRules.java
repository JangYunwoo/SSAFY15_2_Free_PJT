package com.ssafy.seoulisland.casino;

import java.util.List;

/**
 * 777 슬롯 배당표 (13번 6장, 기대값 0.92). 한 판 100냥(칩 1개), 릴은 0~9 숫자 세 개를 서버가 고르게 뽑는다 (1,000가지).
 *
 * <ul>
 *   <li>7-7-7: 20,000냥 (×200, 1가지)</li>
 *   <li>나머지 같은 숫자 3개: 3,800냥 (×38, 9가지)</li>
 *   <li>7 두 개: 500냥 (×5, 27가지)</li>
 *   <li>7 한 개: 100냥 (×1 = 건 돈 그대로, 243가지)</li>
 * </ul>
 * 기대 배당 = (200 + 9×38 + 27×5 + 243×1) / 1000 = 920 / 1000 = 0.92. {@code CasinoRulesTest} 가 1,000가지를 모두 세어 고정한다.
 */
public final class CasinoRules {
    public static final long WAGER = 100;
    public static final long JACKPOT = 20_000;
    public static final long TRIPLE = 3_800;
    public static final long TWO_SEVENS = 500;
    public static final long ONE_SEVEN = 100;
    private CasinoRules() {}

    public static long payout(List<Integer> reels) {
        if (reels == null || reels.size() != 3 || reels.stream().anyMatch(n -> n == null || n < 0 || n > 9))
            throw new IllegalArgumentException("777 릴은 0~9 숫자 세 개여야 합니다.");
        long sevens = reels.stream().filter(n -> n == 7).count();
        if (sevens == 3) return JACKPOT;
        if (reels.get(0).equals(reels.get(1)) && reels.get(1).equals(reels.get(2))) return TRIPLE;
        if (sevens == 2) return TWO_SEVENS;
        if (sevens == 1) return ONE_SEVEN;
        return 0;
    }

    /** 1,000가지를 모두 세어 낸 기대 배당 (건 돈 1 당). */
    public static double expectedReturn() {
        long total = 0;
        for (int a = 0; a < 10; a++) for (int b = 0; b < 10; b++) for (int c = 0; c < 10; c++)
            total += payout(List.of(a, b, c));
        return (double) total / (1000.0 * WAGER);
    }
}
