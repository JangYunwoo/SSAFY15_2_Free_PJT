package com.ssafy.seoulisland.casino.marble;

import java.util.List;
import java.util.Map;

/**
 * 동글마블 규칙 · 금액 (순수 함수). 설계: docs/designs/donggle-marble-20261112.md
 *
 * <p>모든 금액은 정수 냥. 1인 베팅액이 {@link #STAKE_STEP} 의 배수라서 아래 나눗셈은 전부 나머지 없이 떨어진다
 * (매입가 = 베팅액 × 0.12~0.28 → 120의 배수 → /5 · /2 · ×3/2 가 정수).
 * 제한값은 여기 한 곳에만 두고 {@link #config()} 로 화면에 내려준다.
 */
public final class MarbleRules {
    public enum Currency {
        COIN("냥"), LOUNGE_CHIP("칩");
        final String unit;
        Currency(String unit) { this.unit = unit; }
    }
    private MarbleRules() {}

    public static final int TILES = 16;
    public static final int MIN_PLAYERS = 2, MAX_PLAYERS = 4;
    public static final int MIN_ROUNDS = 5, MAX_ROUNDS = 30, DEFAULT_ROUNDS = 15;
    public static final long STAKE_STEP = 1_000, MIN_STAKE = 1_000, MAX_STAKE = 100_000, DEFAULT_STAKE = 5_000;
    static final long BASE_STAKE = 5_000;

    public static final int STEALS = 2, DEFENSES = 1;
    public static final int STEAL_PERCENT = 30, DEFENDED_STEAL_PERCENT = 15, JACKPOT_PERCENT = 25;

    // 단계별 시간 (ms). 주사위는 식보 연출 그대로 2800ms (CasinoLounge.jsx), 그 뒤 말 이동 1700ms
    public static final long ROLL_MS = 4_500, CHOICE_MS = 10_000, DEFENSE_MS = 6_000, RESULT_MS = 3_000;
    /** 대기실에 보여 줄 예상 시간: 선택은 보통 마감 전에 끝나므로 라운드당 15초로 본다 */
    public static long estimateSeconds(int rounds) { return rounds * 15L; }

    public enum Kind { START, LAND, EVENT, JACKPOT, VAULT, REST }
    public record Tile(Kind kind, String name, int group, long basePrice) {
        static Tile land(int group, String name) { return new Tile(Kind.LAND, name, group, 600 + 200L * group); }
        static Tile special(Kind kind, String name) { return new Tile(kind, name, -1, 0); }
    }
    /** 16칸: 땅 10 (2칸씩 5색) · 출발 · 이벤트 2 · 잭팟 · 금고 적립 · 휴식 */
    public static final List<Tile> BOARD = List.of(
            Tile.special(Kind.START, "출발"), Tile.land(0, "망원"), Tile.land(0, "연남"), Tile.land(1, "성수"),
            Tile.special(Kind.REST, "한강 쉼터"), Tile.land(1, "서울숲"), Tile.special(Kind.EVENT, "이벤트"), Tile.land(2, "익선"),
            Tile.special(Kind.JACKPOT, "잭팟"), Tile.land(2, "북촌"), Tile.land(3, "한남"), Tile.land(3, "이태원"),
            Tile.special(Kind.VAULT, "금고 적립"), Tile.land(4, "청담"), Tile.special(Kind.EVENT, "이벤트"), Tile.land(4, "압구정"));

    public static void validate(int capacity, int rounds, long stake) {
        require(capacity >= MIN_PLAYERS && capacity <= MAX_PLAYERS, "정원은 2~4명이에요");
        require(rounds >= MIN_ROUNDS && rounds <= MAX_ROUNDS, "라운드는 5~30 사이로 정해 주세요");
        require(stake >= MIN_STAKE && stake <= MAX_STAKE && stake % STAKE_STEP == 0, "베팅액은 선택한 재화의 1,000 단위로 1,000~100,000이에요");
    }

    public static long price(int tile, long stake) { return BOARD.get(tile).basePrice() * stake / BASE_STAKE; }
    /** 다음 단계로 올리는 비용: 주택 = 매입가의 50%, 빌딩 = 100% */
    public static long buildCost(int tile, long stake, int level) { return level == 0 ? price(tile, stake) / 2 : price(tile, stake); }
    /** 통행료 = 매입가 20% × (빈 땅 1 · 주택 2 · 빌딩 4) × 독점 1.5 × 피버 2 */
    public static long toll(int tile, long stake, int level, boolean monopoly, boolean fever) {
        long toll = price(tile, stake) / 5 * (1L << level);
        if (monopoly) toll = toll * 3 / 2;
        return fever ? toll * 2 : toll;
    }
    /** 강탈 추가 비용: 그 부동산에 실제로 쌓인 예치금의 20% (통행료는 따로 낸다) */
    public static long stealFee(long deposit) { return deposit / 5; }
    public static long vaultFee(long stake) { return stake / 50; }
    public static long jackpotCap(long stake) { return stake / 10; }
    /** 이벤트 "용돈": 다른 참가자가 한 사람에게 주는 금액 */
    public static long giftAmount(long stake) { return stake / 50; }

    public static int feverRounds(int rounds) { return Math.max(1, (rounds + 4) / 5); } // ceil(rounds × 0.2)
    public static boolean fever(int round, int rounds) { return round > rounds - feverRounds(rounds); }

    public static Map<String, Object> config() {
        return Map.ofEntries(Map.entry("minPlayers", MIN_PLAYERS), Map.entry("maxPlayers", MAX_PLAYERS),
                Map.entry("minRounds", MIN_ROUNDS), Map.entry("maxRounds", MAX_ROUNDS), Map.entry("defaultRounds", DEFAULT_ROUNDS),
                Map.entry("roundOptions", List.of(5, 10, 15, 20, 30)),
                Map.entry("minStake", MIN_STAKE), Map.entry("maxStake", MAX_STAKE), Map.entry("stakeStep", STAKE_STEP), Map.entry("defaultStake", DEFAULT_STAKE),
                Map.entry("stakeOptions", List.of(1_000, 3_000, 5_000, 10_000)), Map.entry("secondsPerRound", estimateSeconds(1)), Map.entry("rollMs", ROLL_MS));
    }

    static void require(boolean ok, String message) { if (!ok) throw new IllegalArgumentException(message); }
}
