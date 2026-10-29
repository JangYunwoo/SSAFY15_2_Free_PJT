package com.ssafy.seoulisland.casino;

import java.util.List;

/** Card ids follow the poker deck: 0..12 clubs, 13..25 diamonds, etc. */
public final class BlackjackRules {
    private BlackjackRules() {}

    public static int value(List<Integer> cards) {
        int total = 0;
        int aces = 0;
        for (int card : cards) {
            if (card < 0 || card >= 52) throw new IllegalArgumentException("잘못된 카드예요");
            int rank = card % 13;
            if (rank == 12) { total += 11; aces++; }
            else total += Math.min(rank + 2, 10);
        }
        while (total > 21 && aces-- > 0) total -= 10;
        return total;
    }

    public static boolean natural(List<Integer> cards) {
        return cards.size() == 2 && value(cards) == 21;
    }

    public static boolean dealerHits(List<Integer> cards) { return value(cards) < 17; }

    /** Total returned including the original stake. A natural pays 3:2. */
    public static long payout(List<Integer> player, List<Integer> dealer, long wager) {
        if (wager < 0) throw new IllegalArgumentException("잘못된 베팅 금액이에요");
        int mine = value(player), house = value(dealer);
        if (mine > 21) return 0;
        if (natural(dealer)) return natural(player) ? wager : 0;
        if (natural(player)) return wager + wager * 3 / 2;
        if (house > 21 || mine > house) return Math.multiplyExact(wager, 2);
        return mine == house ? wager : 0;
    }
}
