package com.ssafy.seoulisland.vehiclemodel;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** 성능 계산 식이 스펙 표(§3.3 physics · §5.3 능력치)를 그대로 내는지. DB 없음 */
class VehicleModelRulesTest {
    static final Map<String, Object> OPEN = Map.of("maxSpeed", 11, "boostSpeed", 16, "accel", 1.2, "brake", 20, "reverse", 4,
            "steer", 1.9, "coast", 0.6, "offroad", 0.5, "plaza", 1.0, "durability", 100);
    static final Map<String, Object> KEI = Map.of("maxSpeed", 10.5, "boostSpeed", 15, "accel", 1.5, "brake", 22, "reverse", 4.5,
            "steer", 2.4, "coast", 0.7, "offroad", 0.55, "plaza", 1.0, "durability", 85);
    static final Map<String, Object> SEDAN = Map.of("maxSpeed", 11.5, "boostSpeed", 16.5, "accel", 1.2, "brake", 20, "reverse", 4,
            "steer", 1.8, "coast", 0.5, "offroad", 0.5, "plaza", 1.0, "durability", 110);
    static final Map<String, Object> SUV = Map.of("maxSpeed", 10.3, "boostSpeed", 15, "accel", 1.0, "brake", 18, "reverse", 4.5,
            "steer", 1.7, "coast", 0.7, "offroad", 0.8, "plaza", 1.0, "durability", 130);
    static final Map<String, Object> SPORTS = Map.of("maxSpeed", 12.5, "boostSpeed", 18, "accel", 1.5, "brake", 22, "reverse", 3.5,
            "steer", 1.7, "coast", 0.45, "offroad", 0.35, "plaza", 0.8, "durability", 90);

    static double d(Map<String, Object> p, String k) { return ((Number) p.get(k)).doubleValue(); }

    @Test
    void 스펙_3_3_표의_계산값과_같다() {
        // maxSpeed, boostSpeed, accel, brake, steer
        assertPhysics(OPEN, Map.of("speed", 9, "accel", 6, "steer", 3), 11.99, 17.44, 1.272, 20, 1.957);
        assertPhysics(KEI, Map.of("accel", 9, "steer", 6, "brake", 3), 10.5, 15, 1.635, 22.66, 2.544);
        assertPhysics(SEDAN, Map.of("speed", 9, "brake", 6, "accel", 3), 12.535, 17.985, 1.236, 21.2, 1.8);
        assertPhysics(SUV, Map.of("speed", 6, "brake", 4, "steer", 2), 10.918, 15.9, 1.0, 18.72, 1.734);
        assertPhysics(SPORTS, Map.of("speed", 9, "accel", 6, "brake", 3), 13.625, 19.62, 1.59, 22.66, 1.7);
        assertPhysics(SEDAN, Map.of("speed", 4, "brake", 2), 11.96, 17.16, 1.2, 20.4, 1.8);
        assertPhysics(OPEN, Map.of(), 11, 16, 1.2, 20, 1.9);
    }

    static void assertPhysics(Map<String, Object> base, Map<String, Object> tuning, double max, double boost, double accel, double brake, double steer) {
        var p = VehicleModelRules.physics(base, tuning);
        assertThat(d(p, "maxSpeed")).isEqualTo(max);
        assertThat(d(p, "boostSpeed")).isEqualTo(boost);
        assertThat(d(p, "accel")).isEqualTo(accel);
        assertThat(d(p, "brake")).isEqualTo(brake);
        assertThat(d(p, "steer")).isEqualTo(steer);
        // 등급과 무관한 차종 고정 값
        for (String fixed : List.of("offroad", "plaza", "reverse", "coast", "durability")) assertThat(p.get(fixed)).isEqualTo(base.get(fixed));
    }

    @Test
    void 능력치_막대는_스펙_5_3_표와_같다() {
        // 일반: 속도 / 가속 / 제동 / 조향 / 비포장
        assertThat(VehicleModelRules.stats(OPEN)).containsEntry("speed", 100).containsEntry("accel", 100).containsEntry("brake", 100)
                .containsEntry("steer", 100).containsEntry("offroad", 100).containsEntry("durability", 100);
        assertThat(VehicleModelRules.stats(KEI)).containsEntry("speed", 95).containsEntry("accel", 125).containsEntry("brake", 110)
                .containsEntry("steer", 126).containsEntry("offroad", 103);
        assertThat(VehicleModelRules.stats(SUV)).containsEntry("speed", 94).containsEntry("accel", 83).containsEntry("offroad", 150)
                .containsEntry("durability", 130);
        assertThat(VehicleModelRules.stats(SPORTS)).containsEntry("speed", 114).containsEntry("steer", 89).containsEntry("offroad", 79);
        // 최상급 SEDAN: 114 / 103 / 106 / 95 / 112
        var sedanElite = VehicleModelRules.physics(SEDAN, Map.of("speed", 9, "brake", 6, "accel", 3));
        assertThat(VehicleModelRules.stats(sedanElite)).containsEntry("speed", 114).containsEntry("accel", 103)
                .containsEntry("brake", 106).containsEntry("steer", 95).containsEntry("offroad", 112);
    }

    @Test
    void 튜닝_검증_잠금_범위_예산_터보_상한() {
        assertThat(VehicleModelRules.validateTuning(Map.of("speed", 9, "accel", 6, "steer", 3), "brake", List.of(9, 6, 3), OPEN)).isEmpty();
        assertThat(VehicleModelRules.validateTuning(Map.of("brake", 2), "brake", List.of(4, 2), OPEN)).contains("locked:brake");
        assertThat(VehicleModelRules.validateTuning(Map.of("speed", 11), "brake", List.of(9, 6, 3), OPEN)).contains("range:speed");
        assertThat(VehicleModelRules.validateTuning(Map.of("speed", 4, "accel", 4), "brake", List.of(4, 2), OPEN)).contains("budget:8>6");
        assertThat(VehicleModelRules.validateTuning(Map.of("durability", 5), "brake", List.of(4, 2), OPEN)).contains("unknown:durability");
        var fast = new java.util.HashMap<>(SPORTS);
        fast.put("boostSpeed", 24);
        assertThat(VehicleModelRules.validateTuning(Map.of("speed", 9), "steer", List.of(9, 6, 3), fast)).contains("boostSpeed");
    }
}
