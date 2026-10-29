package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.json.JsonMapper;

/** 집 넓히기 단계 (shared/home-sites.json levels) — DB 없이: 1단계는 예전 고정 방 그대로 · 단계마다 커짐 · 4단계부터 2층 */
class HomeSiteRulesTest {
    final HomeSiteRules rules;

    HomeSiteRulesTest() throws Exception { rules = new HomeSiteRules(JsonMapper.builder().build()); }

    @Test void levelOneIsTheOldFixedRoom() {
        var room = rules.room(1, 0);
        assertThat(rules.level(1).price()).isZero();
        assertThat(rules.level(1).maxFurniture()).isEqualTo(40);
        assertThat(new double[] {room.edgeX(), room.edgeZ(), room.centerX(), room.centerMinZ(), room.centerMaxZ()})
                .containsExactly(new double[] {4.8, 3.8, 4.1, -3.1, 3.0}, org.assertj.core.data.Offset.offset(1e-9));
        assertThat(room.blocks()).containsExactly(new HomeSiteRules.Rect(-4.25, -3.6, -2.75, -2.7), new HomeSiteRules.Rect(-0.8, 2.3, 0.8, 3.9));
    }

    @Test void fiveLevelsGrowAndTwoFloorsStartAtLevelFour() {
        assertThat(rules.maxLevel()).isEqualTo(5);
        for (int l = 2; l <= rules.maxLevel(); l++) {
            var prev = rules.level(l - 1);
            var cur = rules.level(l);
            assertThat(cur.price()).as("단계마다 더 비쌈").isGreaterThan(prev.price());
            assertThat(cur.halfX() * cur.halfZ() * cur.floors()).as("단계마다 더 넓음").isGreaterThan(prev.halfX() * prev.halfZ() * prev.floors());
            assertThat(cur.maxFurniture()).isGreaterThan(prev.maxFurniture());
            assertThat(cur.floors()).isEqualTo(l >= 4 ? 2 : 1);
        }
        assertThat(rules.room(4, 0).blocks()).as("1층: 옷장 · 문 · 계단").hasSize(3);
        assertThat(rules.room(4, 1).blocks()).as("2층: 계단 구멍만").containsExactly(HomeSiteRules.stairs(rules.level(4).halfX(), rules.level(4).halfZ()));
        assertThat(rules.room(5, 0).centerX()).as("DB ck_placed_asset_x 안").isLessThanOrEqualTo(6.5);
        assertThat(rules.room(5, 0).centerMinZ()).as("DB ck_placed_asset_z 안").isGreaterThanOrEqualTo(-4.9);
        assertThat(rules.room(5, 0).centerMaxZ()).isLessThanOrEqualTo(4.8);
        assertThat(rules.level(0)).as("다른 부동산(단계 없음)은 1단계").isEqualTo(rules.level(1));
    }
}
