package com.ssafy.seoulisland.game.xp;

import java.util.List;

/**
 * 게임별 숙련 레벨 곡선 · 표시 등급 (메인스토리.MD "게임별 경험치·랭킹·칭호 설계").
 *
 * <p>레벨 L 에 닿는 누적 경험치 = {@code 20·(L-1) + 5·(L-1)(L-2)/2} — 한 레벨이 앞 레벨보다 5 씩 더 든다.
 * 보통 한 판이 10~20 이라 Lv 10(360) ≈ 25판, Lv 25(1,860) ≈ 120판, Lv 50(6,860) ≈ 450판.
 * 시간당 상한({@code GameXpService.XP_PER_MINUTE_CAP}, 분당 9 = 시간당 540) 으로 숙련 사용자가 Lv 50 에 12~18시간 걸린다.
 * 최고 레벨은 모든 게임 50 (3번 작업 2단계). 50 을 넘는 경험치는 기록으로 남지만 레벨은 50 이다.
 * 10 · 25 · 50 은 숙련 칭호 단계, 표시 등급은 10 레벨마다 바뀐다.
 */
public final class GameMastery {
    public static final int MAX_LEVEL = 50;
    /** 숙련 칭호를 주는 레벨 */
    public static final List<Integer> MILESTONES = List.of(10, 25, 50);
    /** 순위 경험치 배율 기본값 ({@code app.mastery.placement-xp-multiplier}). */
    public static final int DEFAULT_PLACEMENT_MULTIPLIER = 4;
    private static volatile int placementMultiplier = DEFAULT_PLACEMENT_MULTIPLIER;

    /** 표시 등급: 브론즈(1~9) → 실버(10~19) → 골드(20~29) → 플래티넘(30~39) → 다이아(40~50) */
    public enum Tier {
        BRONZE("브론즈", 1), SILVER("실버", 10), GOLD("골드", 20), PLATINUM("플래티넘", 30), DIAMOND("다이아", 40);

        private final String label;
        private final int fromLevel;

        Tier(String label, int fromLevel) {
            this.label = label;
            this.fromLevel = fromLevel;
        }

        public String label() {
            return label;
        }

        public int fromLevel() {
            return fromLevel;
        }
    }

    private GameMastery() {
    }

    /** 순위 점수: 1위 10, 한 순위 내려갈 때마다 1 씩 (최소 1). 순위가 없으면 0. 8명 경기면 1위 10 … 8위 3. */
    public static int placementPoints(int rank) {
        return rank < 1 ? 0 : Math.max(1, 11 - rank);
    }

    /** 순위 경기(레이싱 · 카트 방 · 오리배 · 배틀로얄) 정상 완주 한 판의 숙련 경험치 = 순위 점수 × 배율. */
    public static int placementXp(int rank) {
        return placementPoints(rank) * placementMultiplier;
    }

    public static int placementMultiplier() {
        return placementMultiplier;
    }

    /** 설정({@link PlacementXpConfig}) · 테스트에서 바꾼다. 1 미만은 1. */
    public static void placementMultiplier(int multiplier) {
        placementMultiplier = Math.max(1, multiplier);
    }

    /** 레벨 L 에 닿는 누적 경험치 (L=1 → 0). */
    public static int xpForLevel(int level) {
        int n = Math.max(0, Math.min(level, MAX_LEVEL) - 1);
        return 20 * n + 5 * n * (n - 1) / 2;
    }

    public static int level(int xp) {
        int level = 1;
        while (level < MAX_LEVEL && xpForLevel(level + 1) <= xp) level++;
        return level;
    }

    public static Tier tier(int level) {
        Tier out = Tier.BRONZE;
        for (Tier t : Tier.values()) if (level >= t.fromLevel()) out = t;
        return out;
    }

    /** 아직 닿지 않은 다음 칭호 레벨 (다 닿았으면 null). */
    public static Integer nextMilestone(int level) {
        return MILESTONES.stream().filter(m -> m > level).findFirst().orElse(null);
    }

    /** before 초과 · after 이하 사이에서 새로 닿은 칭호 레벨. */
    public static List<Integer> milestonesCrossed(int before, int after) {
        return MILESTONES.stream().filter(m -> m > before && m <= after).toList();
    }
}
