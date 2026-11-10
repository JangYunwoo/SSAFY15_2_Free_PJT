package com.ssafy.seoulisland.attendance;

import java.time.LocalDate;
import java.util.List;

/**
 * 📅 7일 출석 보상표 · 몇 일째인지 계산 (DB 없이 · {@link AttendanceService} 가 씀).
 *
 * <p>하루 = 한국 시간 날짜. 받은 다음 날부터 다음 칸 (며칠 쉬어도 끊기지 않고 이어서), 7일째를 받은 다음엔 다시 1일째.
 * items: 기존 상점 옷 · 성형외과 얼굴 id ({@link com.ssafy.seoulisland.mvp.CustomizationCatalog} 에 있는 것).
 * hairMale · hairFemale: 미용실 머리 — 캐릭터 성별(base_look.gender)에 맞춰 하나 (동물 주민은 머리를 못 써서 냥).
 * 이미 가진 아이템 · 칭호는 {@link #FALLBACK_COINS} 냥으로 바꿔 준다.
 */
public final class AttendanceRewards {
    private AttendanceRewards() {}

    public static final int DAYS = 7;
    /** 이미 가진 옷 · 얼굴 · 머리 · 칭호 (또는 동물 주민의 머리) 대신 주는 냥 */
    public static final int FALLBACK_COINS = 300;

    public record Reward(int day, int coins, List<String> items, String hairMale, String hairFemale, String titleCode, String titleLabel) {
        /** 이 성별이 받는 머리 (없으면 null) */
        public String hairFor(String gender) {
            return "f".equals(gender) ? hairFemale : hairMale;
        }
    }

    public static final List<Reward> REWARDS = List.of(
            new Reward(1, 100, List.of(), null, null, null, null),
            new Reward(2, 0, List.of(), "hair_buzz", "hair_braid_twin", null, null),               // 남자 까까머리 · 여자 크림 땋은 양갈래
            new Reward(3, 0, List.of(), null, null, "attendance:3", "서울섬 단골"),
            new Reward(4, 200, List.of(), null, null, null, null),
            new Reward(5, 0, List.of("eyes_cool"), null, null, null, null),                        // 시크한 눈
            new Reward(6, 0, List.of("zipup_black_over"), null, null, null, null),                 // 블랙 오버핏 후드집업
            new Reward(7, 0, List.of(), null, null, "attendance:7", "서울섬 원주민"));

    public static Reward of(int day) {
        return REWARDS.get(day - 1);
    }

    /**
     * 오늘 받을 차례 (1 ~ 7). 오늘 이미 받았으면 받은 날 그대로 · 쉬었다 와도 다음 칸 · 7일째 다음은 1일째.
     * @param streak 마지막으로 받은 날이 몇 일째였나 (없으면 0)
     * @param last 마지막으로 받은 날 (없으면 null)
     */
    public static int dayFor(int streak, LocalDate last, LocalDate today) {
        if (last == null || streak <= 0) return 1;
        if (last.equals(today)) return streak;
        return streak < DAYS ? streak + 1 : 1;
    }

    /** 달력에 도장이 찍힌 칸 수 (7일을 다 받고 새 주가 시작되면 0) */
    public static int stamped(int streak, LocalDate last, LocalDate today) {
        if (last == null || streak <= 0) return 0;
        if (last.equals(today)) return streak;
        return streak < DAYS ? streak : 0;
    }
}
