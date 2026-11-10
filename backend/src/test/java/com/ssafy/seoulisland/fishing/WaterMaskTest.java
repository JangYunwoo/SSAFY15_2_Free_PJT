package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** 서버 물 지도 (shared/water-mask.json): 선착장 · 바다/한강 · 땅 · 지도 밖. 파일이 지금 지도와 같은지는 frontend tests/ownBoat.test.js 가 본다 */
class WaterMaskTest {
    final WaterMask water = new WaterMask();

    @Test void piersAreOnTheWaterAndTheirLandSideIsNot() {
        assertThat(water.piers()).extracting(WaterMask.Pier::id)
                .contains("gangseo", "ichon", "ttukseom", "gangdong", "yeouido", "jamwon", "jamsil", "gangwon", "farm", "nodeul");
        for (WaterMask.Pier p : water.piers()) {
            assertThat(water.boatWater(p.boatAt()[0], p.boatAt()[1])).as(p.id() + " 배 대는 곳").isTrue();
            assertThat(water.boatWater(p.land()[0], p.land()[1])).as(p.id() + " 뭍").isFalse();
        }
    }

    @Test void hanRiverAndSeaAreFishableButLandAndOutsideAreNot() {
        WaterMask.Pier ichon = water.pier("ichon").orElseThrow();
        assertThat(water.fishingWater(ichon.boatAt()[0], ichon.boatAt()[1])).contains("han");
        WaterMask.Pier gangwon = water.pier("gangwon").orElseThrow();
        assertThat(water.fishingWater(gangwon.boatAt()[0], gangwon.boatAt()[1] + 6)).contains("sea");
        assertThat(water.fishingWater(ichon.land()[0], ichon.land()[1] - 3)).as("뭍 안쪽").isEmpty();
        assertThat(water.fishingWater(99_999, 99_999)).as("지도 밖").isEmpty();
        assertThat(water.boatWater(Double.NaN, 0)).isFalse();
    }

    @Test void nearestPierWithinReach() {
        WaterMask.Pier jamsil = water.pier("jamsil").orElseThrow();
        assertThat(water.nearestPier(jamsil.boatAt()[0] + 1, jamsil.boatAt()[1], 8)).map(WaterMask.Pier::id).contains("jamsil");
        assertThat(water.nearestPier(jamsil.boatAt()[0] + 40, jamsil.boatAt()[1] + 40, 8)).isEmpty();
    }
}
