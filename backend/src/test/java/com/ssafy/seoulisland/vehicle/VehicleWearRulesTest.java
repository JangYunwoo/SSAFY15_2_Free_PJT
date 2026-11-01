package com.ssafy.seoulisland.vehicle;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

/** 13번 5장 기본안 숫자: 수리비 · 마모 · 등록세 식 (DB 없이). */
class VehicleWearRulesTest {

    @Test
    void repairCostIsPriceTimesOnePercentPerTenPercentMissing() {
        assertThat(VehicleWear.repairCost(4_800, 100)).isZero();
        assertThat(VehicleWear.repairCost(4_800, 90)).isEqualTo(48);
        assertThat(VehicleWear.repairCost(4_800, 50)).isEqualTo(240);
        assertThat(VehicleWear.repairCost(2_400, 95)).isEqualTo(12);
        assertThat(VehicleWear.repairCost(1_001, 90)).as("올림").isEqualTo(11);
        assertThat(VehicleWear.repairCost(0, 50)).as("기본 모델(가격 0)은 0").isZero();
        assertThat(VehicleWear.repairCost(-5, 50)).isZero();
        assertThat(VehicleWear.repairCost(4_800, 120)).isZero();
        assertThatThrownBy(() -> VehicleWear.repairCost(Long.MAX_VALUE, 50)).isInstanceOf(ArithmeticException.class);
    }

    @Test
    void wearEveryTenRacesWithFloor() {
        assertThat(VehicleWear.afterRace(100, 0)).isEqualTo(100);
        assertThat(VehicleWear.afterRace(100, 8)).isEqualTo(100);
        assertThat(VehicleWear.afterRace(100, 9)).isEqualTo(90);
        assertThat(VehicleWear.afterRace(55, 9)).isEqualTo(50);
        assertThat(VehicleWear.afterRace(50, 9)).isEqualTo(50);
    }

    @Test
    void registrationTaxFromSecondCar() {
        assertThat(VehicleWear.registrationTax(4_800, 0)).as("첫 차 면제").isZero();
        assertThat(VehicleWear.registrationTax(4_800, 1)).isEqualTo(240);
        assertThat(VehicleWear.registrationTax(2_400, 3)).isEqualTo(120);
        assertThat(VehicleWear.registrationTax(2_401, 1)).as("올림").isEqualTo(121);
        assertThat(VehicleWear.registrationTax(0, 2)).isZero();
    }
}
