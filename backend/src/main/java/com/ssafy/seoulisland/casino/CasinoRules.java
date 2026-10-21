package com.ssafy.seoulisland.casino;

import java.util.List;

/** 개발 테스트용 777 규칙. 정식 공개 전에 가격·배당과 운영 정책을 다시 확정한다. */
public final class CasinoRules {
    public static final long WAGER = 100;
    public static final long JACKPOT = 10_000;
    private CasinoRules() {}

    public static long payout(List<Integer> reels) {
        if (reels == null || reels.size() != 3 || reels.stream().anyMatch(n -> n == null || n < 0 || n > 9))
            throw new IllegalArgumentException("777 릴은 0~9 숫자 세 개여야 합니다.");
        return reels.equals(List.of(7, 7, 7)) ? JACKPOT : 0;
    }
}
