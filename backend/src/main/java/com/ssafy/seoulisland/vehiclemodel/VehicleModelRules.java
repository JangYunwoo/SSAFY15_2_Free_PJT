package com.ssafy.seoulisland.vehiclemodel;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 차종 · 등급 성능 계산 (docs/designs/vehicle-class-and-performance-spec.md §3.2 · §5.3).
 *
 * <p>physics 는 언제나 서버가 계산한다: {@code round(base[f] × (1 + tuning[f]/100), 3)}.
 * {@code speed} 보너스는 maxSpeed · boostSpeed 에 함께, accel · brake · steer 는 같은 이름 필드에 곱한다.
 * offroad · plaza · reverse · coast · durability 는 등급과 무관한 차종 고정 값이다.
 * 프론트 폴백(frontend/src/game/vehicleModels.js)도 같은 식을 쓴다.
 */
public final class VehicleModelRules {
    private VehicleModelRules() {}

    public static final List<String> STATS = List.of("speed", "accel", "brake", "steer");
    public static final int MAX_STAT_BONUS = 10;
    public static final double MAX_BOOST_SPEED = 25;
    /** 하루 일과 수입 (스펙 §7.1). 상점 "다음 목표" 예상 일수에 쓴다. */
    public static final long DAILY_ROUTINE_COINS = 640;

    /** 튜닝(%) 을 기본 physics 에 곱한다. 모르는 필드 · 음수는 0 으로 본다 */
    public static Map<String, Object> physics(Map<String, Object> base, Map<String, Object> tuning) {
        Map<String, Object> out = new LinkedHashMap<>(base);
        int speed = bonus(tuning, "speed");
        out.put("maxSpeed", scale(base.get("maxSpeed"), speed));
        out.put("boostSpeed", scale(base.get("boostSpeed"), speed));
        for (String f : List.of("accel", "brake", "steer")) out.put(f, scale(base.get(f), bonus(tuning, f)));
        return out;
    }

    /**
     * 상점 능력치 막대 (OPEN 일반 = 100, 반올림 정수). 스펙 §5.3 식 + 내구도(차종 값 그대로).
     */
    public static Map<String, Integer> stats(Map<String, Object> p) {
        Map<String, Integer> s = new LinkedHashMap<>();
        s.put("speed", pct(num(p.get("maxSpeed")) / 11));
        s.put("accel", pct(num(p.get("accel")) / 1.2));
        s.put("brake", pct(num(p.get("brake")) / 20));
        s.put("steer", pct(num(p.get("steer")) / 1.9));
        s.put("offroad", pct(num(p.get("boostSpeed")) * num(p.get("offroad")) / (16 * 0.5)));
        s.put("durability", (int) Math.round(num(p.getOrDefault("durability", 100))));
        return s;
    }

    /**
     * 모델 튜닝 검증 (스펙 §3.2 규칙 2 · §9.1): 잠금 능력치 0, 한 능력치 0~10, 합계 ≤ 등급 예산, 계산된 boostSpeed ≤ 25.
     * 위반 목록을 돌려준다(빈 목록 = 통과). 시드 테스트와 모델 추가 검사에 쓴다.
     */
    public static List<String> validateTuning(Map<String, Object> tuning, String lockedStat, List<Integer> budget,
            Map<String, Object> base) {
        var errors = new java.util.ArrayList<String>();
        int sum = 0;
        for (var e : tuning.entrySet()) {
            if (!STATS.contains(e.getKey())) { errors.add("unknown:" + e.getKey()); continue; }
            int v = bonus(tuning, e.getKey());
            if (v < 0 || v > MAX_STAT_BONUS) errors.add("range:" + e.getKey());
            if (e.getKey().equals(lockedStat) && v != 0) errors.add("locked:" + e.getKey());
            sum += v;
        }
        int allowed = budget.stream().mapToInt(Integer::intValue).sum();
        if (sum > allowed) errors.add("budget:" + sum + ">" + allowed);
        if (num(physics(base, tuning).get("boostSpeed")) > MAX_BOOST_SPEED) errors.add("boostSpeed");
        return errors;
    }

    private static int bonus(Map<String, Object> tuning, String key) {
        Object v = tuning == null ? null : tuning.get(key);
        return v instanceof Number n ? n.intValue() : 0;
    }

    private static double scale(Object base, int bonusPercent) {
        return BigDecimal.valueOf(num(base)).multiply(BigDecimal.valueOf(100 + bonusPercent))
                .divide(BigDecimal.valueOf(100), 3, RoundingMode.HALF_UP).stripTrailingZeros().doubleValue();
    }

    private static int pct(double ratio) { return (int) Math.round(ratio * 100); }

    static double num(Object v) {
        if (v instanceof Number n) return n.doubleValue();
        throw new IllegalArgumentException("physics value is not a number: " + v);
    }
}
