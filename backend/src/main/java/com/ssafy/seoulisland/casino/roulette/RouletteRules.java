package com.ssafy.seoulisland.casino.roulette;

/** Thirty equal visible sectors; weighted server outcomes return 0.92 wager units (13번 6장 RTP 통일). */
public final class RouletteRules {
    public static final long WAGER = 100;
    public static final long MIN_WAGER = 1;
    public static final long MAX_SAFE_WAGER = Long.MAX_VALUE / 20;
    public static final int SEGMENTS = 30;
    public static final int TOTAL_WEIGHT = 1000;
    private static final int[] OUTCOMES = {0, 1, 3, 5, 10, 20};
    private static final int[] WEIGHTS = {525, 360, 70, 30, 10, 5};
    private static final int[] MULTIPLIERS = new int[SEGMENTS];
    static {
        MULTIPLIERS[0] = 20;
        MULTIPLIERS[15] = 10;
        MULTIPLIERS[7] = 5;
        MULTIPLIERS[13] = MULTIPLIERS[22] = 3;
        for (int index : new int[] {4, 10, 18, 20, 25, 27, 29}) MULTIPLIERS[index] = 1;
    }

    private RouletteRules() {}

    public static boolean validWager(Long wager) {
        return wager != null && wager >= MIN_WAGER && wager <= MAX_SAFE_WAGER;
    }

    public static int multiplier(int segment) {
        if (segment < 0 || segment >= SEGMENTS) throw new IllegalArgumentException("Invalid roulette segment");
        return MULTIPLIERS[segment];
    }

    /** Maps a uniformly drawn ticket to one of the six weighted outcomes. */
    public static int weightedOutcome(int ticket) {
        if (ticket < 0 || ticket >= TOTAL_WEIGHT) throw new IllegalArgumentException("Invalid roulette ticket");
        for (int outcome = 0; outcome < WEIGHTS.length; outcome++) {
            if (ticket < WEIGHTS[outcome]) return outcome;
            ticket -= WEIGHTS[outcome];
        }
        throw new IllegalStateException("Roulette weights do not cover all tickets");
    }

    /** V59's 0..11 column stores a 0..5 outcome code; UUID selects its visible sector. */
    public static int visualSegment(java.util.UUID roundId, int storedOutcome) {
        if (storedOutcome < 0 || storedOutcome >= OUTCOMES.length)
            throw new IllegalArgumentException("Invalid roulette outcome");
        int[] matches = new int[SEGMENTS];
        int count = 0;
        for (int segment = 0; segment < SEGMENTS; segment++)
            if (MULTIPLIERS[segment] == OUTCOMES[storedOutcome]) matches[count++] = segment;
        return matches[(int) Math.floorMod(roundId.getLeastSignificantBits(), (long) count)];
    }

    /** Read old V59 rounds by their persisted payout, not the old 0..11 stop encoding. */
    public static int visualSegmentForMultiplier(java.util.UUID roundId, int multiplier) {
        for (int outcome = 0; outcome < OUTCOMES.length; outcome++)
            if (OUTCOMES[outcome] == multiplier) return visualSegment(roundId, outcome);
        throw new IllegalArgumentException("Invalid roulette multiplier");
    }

    public static double expectedMultiplier() {
        int total = 0;
        for (int outcome = 0; outcome < OUTCOMES.length; outcome++)
            total += OUTCOMES[outcome] * WEIGHTS[outcome];
        return (double) total / TOTAL_WEIGHT;
    }
}
