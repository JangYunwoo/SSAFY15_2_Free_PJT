package com.ssafy.seoulisland.game.xp;

import java.util.List;

/**
 * 게임별 숙련 레벨 곡선 · 표시 등급 (메인스토리.MD "게임별 경험치·랭킹·칭호 설계").
 *
 * <p>레벨 L 에 닿는 누적 경험치 = {@code 20·(L-1) + 5·(L-1)(L-2)/2} — 한 레벨이 앞 레벨보다 5 씩 더 든다.
 * 보통 한 판이 10~20 이라 Lv 10(360) ≈ 25판, Lv 25(1,860) ≈ 120판, Lv 50(6,860) ≈ 450판.
 * 10 · 25 · 50 은 숙련 칭호 단계 (다음 단계에서 칭호를 준다) 이고 표시 등급이 바뀌는 자리와 같다.
 */
public final class GameMastery {
    public static final int MAX_LEVEL = 99;
    /** 숙련 칭호를 주는 레벨 */
    public static final List<Integer> MILESTONES = List.of(10, 25, 50);

    /** 표시 등급: 브론즈(1) → 실버(10) → 골드(25) → 플래티넘(50) → 다이아(75) */
    public enum Tier {
        BRONZE("브론즈", 1), SILVER("실버", 10), GOLD("골드", 25), PLATINUM("플래티넘", 50), DIAMOND("다이아", 75);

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
