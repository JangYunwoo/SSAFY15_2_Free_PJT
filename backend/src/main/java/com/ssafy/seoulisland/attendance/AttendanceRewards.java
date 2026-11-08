package com.ssafy.seoulisland.attendance;

import java.time.LocalDate;
import java.util.List;

/**
 * 📅 14일 연속 출석 보상표 · 연속 계산 (DB 없이 · {@link AttendanceService} 가 씀).
 *
 * <p>하루 = 한국 시간 날짜. 어제 받았으면 +1, 하루라도 건너뛰면 1일째, 14일째를 받은 다음 날은 다시 1일째.
 * items: 기존 상점 옷 · 소품 · 성형외과 얼굴 · 미용실 머리 id (shared/customization.json). hair: 미용실 머리 중 아직 없는 것 하나.
 * 이미 가진 아이템 · 칭호는 {@link #FALLBACK_COINS} 냥으로 바꿔 준다. big: 달력에서 크게 보이는 날.
 */
public final class AttendanceRewards {
    private AttendanceRewards() {}

    public static final int DAYS = 14;
    /** 이미 가진 옷 · 얼굴 · 머리 · 칭호 대신 주는 냥 */
    public static final int FALLBACK_COINS = 300;

    public record Reward(int day, int coins, List<String> items, boolean hair, String titleCode, String titleLabel, boolean big) {}

    private static Reward coins(int day, int coins) {
        return new Reward(day, coins, List.of(), false, null, null, false);
    }

    // 3 · 7 · 10 · 14일째 기존 아이템은 사용자가 정해 주면 items 에 넣는다
    public static final List<Reward> REWARDS = List.of(
            coins(1, 100),
            coins(2, 150),
            new Reward(3, 0, List.of(), false, "attendance:3", "서울섬 단골", true),
            coins(4, 200),
            coins(5, 250),
            coins(6, 500),
            new Reward(7, 0, List.of(), false, "attendance:7", "일주일 주민", true),
            coins(8, 300),
            coins(9, 350),
            new Reward(10, 0, List.of(), true, null, null, true),
            coins(11, 400),
            coins(12, 450),
            coins(13, 500),
            new Reward(14, 1000, List.of(), false, null, null, true));

    public static Reward of(int day) {
        return REWARDS.get(day - 1);
    }

    /**
     * 오늘 받을 차례 (1 ~ 14). 오늘 이미 받았으면 받은 날 그대로.
     * @param streak 마지막으로 받은 날이 몇 일째였나 (없으면 0)
     * @param last 마지막으로 받은 날 (없으면 null)
     */
    public static int dayFor(int streak, LocalDate last, LocalDate today) {
        if (last == null || streak <= 0) return 1;
        if (last.equals(today)) return streak;
        if (last.equals(today.minusDays(1)) && streak < DAYS) return streak + 1;
        return 1;
    }

    /** 달력에 도장이 찍힌 칸 수 (오늘 받기 전이면 이어지는 연속만, 끊겼거나 14일을 다 돌았으면 0) */
    public static int stamped(int streak, LocalDate last, LocalDate today) {
        if (last == null || streak <= 0) return 0;
        if (last.equals(today)) return streak;
        return dayFor(streak, last, today) == 1 ? 0 : streak;
    }
}
