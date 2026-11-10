package com.ssafy.seoulisland.casino;

/** The dealer takes whole chips from positive net profit, never from returned principal. */
public final class CasinoDealerFee {
    private CasinoDealerFee() {}

    public static long amount(long wager, long grossPayout) {
        if (wager < 0 || grossPayout < 0) throw new IllegalArgumentException("negative settlement");
        return grossPayout > wager ? (grossPayout - wager) / 10 : 0;
    }

    public static long payout(long wager, long grossPayout) {
        return grossPayout - amount(wager, grossPayout);
    }
}
