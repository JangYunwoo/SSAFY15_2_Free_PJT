package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import tools.jackson.databind.json.JsonMapper;

/** 이동 판정 순수 함수 (14번 T4): shared/island-movement.json 값 · 걷기 · 차 · 순번 감김 */
class IslandMoveGuardTest {

    final IslandMoveGuard.Rules rules = IslandMoveGuard.Rules.load(JsonMapper.builder().build());

    static IslandMoveGuard.Pose walker(double x, double z) {
        return new IslandMoveGuard.Pose(x, z, false, false, 0, 0);
    }

    static IslandMoveGuard.Pose driver(double x, double z) {
        return new IslandMoveGuard.Pose(x, z, true, true, x, z);
    }

    @Test
    @DisplayName("shared 값: 걷기 상한 = 6 × 1.5 × 2 × 1.5 = 27 m/s, QA 빠른 계정 ×8, 차는 등급 배율 · F1 은 자동 운전 최고속")
    void 상한() {
        assertThat(rules.walkLimit(null)).isEqualTo(27);
        assertThat(rules.walkLimit(UUID.fromString("a4285f9c-3af8-442d-9f83-5231513232e5"))).isEqualTo(27 * 8);
        double common = rules.carLimit(null);
        assertThat(common).isEqualTo(25 * 2.5 * 1.5 * 0.75 * 1.5);
        assertThat(rules.carLimit(Map.of("grade", "ELITE"))).isEqualTo(common * 2.2);
        assertThat(rules.carLimit(Map.of("grade", "elite", "realModel", "f1"))).isGreaterThan(333 * 0.75);
    }

    @Test
    @DisplayName("걷기: 1초에 20m 통과 · 50m 는 walk_speed · 0.1초 안 두 move 도 한 tick(0.1초)+0.3초로 잼")
    void 걷기() {
        assertThat(IslandMoveGuard.check(rules, walker(0, 0), walker(20, 0), 1000, 27, 100)).isNull();
        assertThat(IslandMoveGuard.check(rules, walker(0, 0), walker(50, 0), 1000, 27, 100)).isEqualTo(IslandMoveGuard.WALK);
        assertThat(IslandMoveGuard.check(rules, walker(0, 0), walker(10, 0), 5, 27, 100)).isNull();
        assertThat(IslandMoveGuard.check(rules, walker(0, 0), walker(11, 0), 5, 27, 100)).isEqualTo(IslandMoveGuard.WALK);
    }

    @Test
    @DisplayName("차: 상한 안 통과 · 넘으면 car_speed · 차와 주민이 3m 넘게 떨어지면 car_far · 막 내리면 차 속도로")
    void 차() {
        assertThat(IslandMoveGuard.check(rules, driver(0, 0), driver(60, 0), 1000, 27, 100)).isNull();
        assertThat(IslandMoveGuard.check(rules, driver(0, 0), driver(200, 0), 1000, 27, 100)).isEqualTo(IslandMoveGuard.CAR);
        assertThat(IslandMoveGuard.check(rules, driver(0, 0), new IslandMoveGuard.Pose(0, 0, true, true, 50, 0), 1000, 27, 100))
                .isEqualTo(IslandMoveGuard.CAR_FAR);
        assertThat(IslandMoveGuard.check(rules, driver(0, 0), walker(60, 0), 1000, 27, 100)).as("막 내림").isNull();
        assertThat(IslandMoveGuard.check(rules, walker(0, 0), driver(2, 0), 1000, 27, 100)).as("막 탐").isNull();
    }

    @Test
    @DisplayName("순번 u16: 뒤면 true · 같거나 앞이면 false · 65535 → 1 감김 통과 · 처음(-1)은 늘 true")
    void 순번() {
        assertThat(IslandMoveGuard.newer(5, -1)).isTrue();
        assertThat(IslandMoveGuard.newer(11, 10)).isTrue();
        assertThat(IslandMoveGuard.newer(10, 10)).isFalse();
        assertThat(IslandMoveGuard.newer(9, 10)).isFalse();
        assertThat(IslandMoveGuard.newer(1, 65535)).isTrue();
        assertThat(IslandMoveGuard.newer(65535, 1)).isFalse();
    }

    @Test
    @DisplayName("모드: 모르는 값은 observe (기본)")
    void 모드() {
        assertThat(IslandMoveGuard.Mode.of("enforce")).isEqualTo(IslandMoveGuard.Mode.ENFORCE);
        assertThat(IslandMoveGuard.Mode.of(" OFF ")).isEqualTo(IslandMoveGuard.Mode.OFF);
        assertThat(IslandMoveGuard.Mode.of("??")).isEqualTo(IslandMoveGuard.Mode.OBSERVE);
        assertThat(IslandMoveGuard.Mode.of(null)).isEqualTo(IslandMoveGuard.Mode.OBSERVE);
    }
}
