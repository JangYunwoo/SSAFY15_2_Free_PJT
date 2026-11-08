package com.ssafy.seoulisland.attendance;

import java.time.LocalDate;
import java.util.List;

/**
 * 📅 14일 연속 출석 보상표 · 연속 계산 (DB 없이 · {@link AttendanceService} 가 씀).
 *
 * <p>하루 = 한국 시간 날짜. 어제 받았으면 +1, 하루라도 건너뛰면 1일째, 14일째를 받은 다음 날은 다시 1일째.
 * 한정 옷 (shared/customization.json 의 reward 아이템) · 칭호를 이미 가졌으면 {@link #FALLBACK_COINS} 냥으로 바꿔 준다.
 * hair: 미용실 머리 중 아직 없는 것 하나 (다 있으면 냥).
 */
public final class AttendanceRewards {
    private AttendanceRewards() {}

    public static final int DAYS = 14;
    /** 이미 가진 옷 · 머리 · 칭호 대신 주는 냥 */
    public static final int FALLBACK_COINS = 300;

    /** n일째 보상: coins 냥 + item 한정 옷(없으면 null) + hair 미용실 머리 하나 + title 칭호(code · label, 없으면 null) */
    public record Reward(int day, int coins, String item, boolean hair, String titleCode, String titleLabel) {
        boolean big() { return item != null || hair || titleCode != null; }
    }

    public static final List<Reward> REWARDS = List.of(
            new Reward(1, 100, null, false, null, null),
            new Reward(2, 150, null, false, null, null),
            new Reward(3, 0, "attend_cap_mint", false, null, null),
            new Reward(4, 200, null, false, null, null),
            new Reward(5, 250, null, false, null, null),
            new Reward(6, 500, null, false, null, null),
            new Reward(7, 0, "attend_hoodie_mint", false, "attendance:7", "일주일 주민"),
            new Reward(8, 300, null, false, null, null),
            new Reward(9, 350, null, false, null, null),
            new Reward(10, 0, null, true, null, null),
            new Reward(11, 400, null, false, null, null),
            new Reward(12, 450, null, false, null, null),
            new Reward(13, 500, null, false, null, null),
            new Reward(14, 1000, "attend_bag_gold", false, "attendance:14", "서울섬 단골"));
    /** 14일째는 가방과 함께 신발도 */
    public static final String DAY14_EXTRA_ITEM = "attend_shoes_mint";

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
