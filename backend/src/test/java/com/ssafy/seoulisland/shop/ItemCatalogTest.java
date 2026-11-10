package com.ssafy.seoulisland.shop;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import java.util.List;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

// 가구 층(mount) · 벽걸이 틈 · 받침 위 소품 (frontend furnitureMount.js wallGap · placedLayer 와 같은 식)
class ItemCatalogTest {

    private static final ItemCatalog CATALOG;
    static {
        try { CATALOG = new ItemCatalog(JsonMapper.builder().build()); } catch (Exception e) { throw new IllegalStateException(e); }
    }

    @Test
    void mount_없으면_바닥_벽걸이_천장걸이() {
        assertThat(CATALOG.item("cream_sofa").mount()).isEqualTo("floor");
        assertThat(CATALOG.item("hanging_terrarium").mount()).isEqualTo("wall");
        assertThat(CATALOG.item("hanging_terrarium").wallMount()).isTrue();
        assertThat(CATALOG.item("hanging_macrame_planter").mount()).isEqualTo("ceiling");
        assertThat(CATALOG.item("hanging_macrame_planter").wallMount()).isFalse();
        assertThat(CATALOG.item("darkwood_wardrobe").width()).isEqualTo(2.0);
        assertThat(CATALOG.item("darkwood_wardrobe").depth()).isEqualTo(1.0);
        // 러그는 바닥 가구 아래 · 러그끼리도 겹쳐 깔 수 있음 · 창문은 벽걸이
        assertThat(CATALOG.item("cream_crochet_rug").mount()).isEqualTo("rug");
        assertThat(ItemCatalog.clashes("rug", "rug")).isFalse();
        assertThat(ItemCatalog.clashes("rug", "floor")).isFalse();
        assertThat(ItemCatalog.clashes("floor", "floor")).isTrue();
        assertThat(CATALOG.item("sage_gingham_window").wallMount()).isTrue();
    }

    @Test
    void 예전_가구는_없음() {
        for (String id : List.of("sofa_mint", "table_round", "chair_wood", "bed_pink", "lamp_floor", "shelf_book", "plant_pot", "rug_round",
                "tv_retro", "piano", "fridge", "cushion"))
            assertThat(CATALOG.all()).as(id).noneMatch(i -> i.id().equals(id));
        assertThat(CATALOG.all().stream().filter(i -> i.furnitureKind() && !i.reward()).count()).isEqualTo(196); // 수족관 3 · 1차 25 · 2차 40 · 3차 29 · 4차 23 · 창문 5 · 러그 4 · 5차 33 · 6차 23 (러그 3 포함) · 통나무 침대 이불 무늬 11
    }

    @Test
    void 벽걸이_틈은_rot_마다_등쪽_벽() {
        var hang = CATALOG.item("hanging_terrarium"); // 1×1 → 등 두께 0.5 · 벽 ±4.8 / ±3.8
        assertThat(hang.wallGap(2, -3.3, 0, 4.8, 3.8)).isCloseTo(0, within(1e-9));
        assertThat(hang.wallGap(2, -2.7, 0, 4.8, 3.8)).isCloseTo(0.6, within(1e-9));
        assertThat(hang.wallGap(2, 0, 0, 4.8, 3.8)).isCloseTo(3.3, within(1e-9));
        assertThat(hang.wallGap(-4.1, 0, 1, 4.8, 3.8)).isCloseTo(0.2, within(1e-9));
        assertThat(hang.wallGap(2, 3.0, 2, 4.8, 3.8)).isCloseTo(0.3, within(1e-9));
        assertThat(hang.wallGap(4.1, 0, 3, 4.8, 3.8)).isCloseTo(0.2, within(1e-9));
        assertThat(hang.wallGap(4.1, 0, 1, 4.8, 3.8)).as("rot 1 은 -x 벽").isGreaterThan(ItemCatalog.Item.WALL_REACH);
        assertThat(hang.wallGap(2, -3.0, 0, 4.6, 3.6)).as("예전 내 집 방 ±4.6 / ±3.6").isCloseTo(0.1, within(1e-9));
        assertThat(hang.wallGap(0, -4, 0, 4.8, 3.8)).as("벽 밖은 0").isZero();
        assertThat(CATALOG.item("cream_sofa").wallGap(0, 0, 0, 4.8, 3.8)).as("벽걸이 아니면 0").isZero();
        assertThat(ItemCatalog.Item.WALL_REACH).isEqualTo(0.6);
    }

    // 올려놓기: 소품(tabletop) 칸이 같은 집 층 받침(surface) 칸 안에 다 들어가면 "top" · 놓는 순서와 상관없음 · 걸치면 바닥
    @Test
    void 받침_위_소품은_top_층() {
        var console3 = CATALOG.item("wood_long_console");
        var lamp = CATALOG.item("sheep_mood_lamp");
        assertThat(console3.surface()).isEqualTo(0.72);
        assertThat(lamp.tabletop()).isTrue();
        assertThat(CATALOG.item("cream_sofa").surface()).isZero();
        assertThat(CATALOG.item("oak_barrel").tabletop()).isFalse();
        var all = List.of(
                new ItemCatalog.Placed(lamp, 0, -3.1, 0, 0),                      // 콘솔 위 (먼저 놓아도 됨)
                new ItemCatalog.Placed(console3, 0, -3.1, 0, 0),                  // 칸 -1.5..1.5 × -3.6..-2.6
                new ItemCatalog.Placed(lamp, 1.5, -3.1, 0, 0),                    // 반 칸 걸침 → 바닥
                new ItemCatalog.Placed(lamp, 0, -3.1, 0, 1),                      // 2층 → 1층 콘솔은 받침이 아님
                new ItemCatalog.Placed(CATALOG.item("oak_barrel"), 1, -3.1, 0, 0), // 소품이 아니면 못 올림
                new ItemCatalog.Placed(CATALOG.item("carrot_cake"), 5, 1, 0, 0),
                new ItemCatalog.Placed(console3, 5, 0, 1, 0),                     // 세로로 돌린 콘솔: 칸 4.5..5.5 × -1.5..1.5
                new ItemCatalog.Placed(CATALOG.item("carrot_cake"), 6, 0, 0, 0));
        assertThat(ItemCatalog.placedLayer(all, 0)).isEqualTo("top");
        assertThat(ItemCatalog.placedLayer(all, 1)).isEqualTo("floor");
        assertThat(ItemCatalog.placedLayer(all, 2)).isEqualTo("floor");
        assertThat(ItemCatalog.placedLayer(all, 3)).isEqualTo("floor");
        assertThat(ItemCatalog.placedLayer(all, 4)).isEqualTo("floor");
        assertThat(ItemCatalog.placedLayer(all, 5)).isEqualTo("top");
        assertThat(ItemCatalog.placedLayer(all, 7)).isEqualTo("floor");
    }

    @Test
    void 선반장은_단마다_층이_따로() {
        var hutch = CATALOG.item("wood_wall_hutch");
        var clock = CATALOG.item("classic_alarm_clock");
        assertThat(hutch.surface()).isEqualTo(0.75);
        assertThat(hutch.shelves()).isEqualTo(2); // 윗면 0.75 + 선반 1.3 · 1.8
        assertThat(CATALOG.item("wood_long_console").shelves()).isZero();
        var all = List.of(
                new ItemCatalog.Placed(hutch, 0, -3.1, 0, 0),                 // 칸 -1..1 × -3.6..-2.6
                new ItemCatalog.Placed(clock, 0.5, -3.1, 0, 0, 0),
                new ItemCatalog.Placed(clock, 0.5, -3.1, 0, 0, 1),
                new ItemCatalog.Placed(clock, 0.5, -3.1, 0, 0, 2),
                new ItemCatalog.Placed(clock, -0.5, -3.1, 0, 0, 5),           // 없는 단 → 가장 위 단
                new ItemCatalog.Placed(CATALOG.item("wood_long_console"), 4, 0, 0, 0),
                new ItemCatalog.Placed(clock, 4, 0, 0, 0, 2));                // 선반 없는 받침 → 윗면
        assertThat(ItemCatalog.placedLayer(all, 1)).isEqualTo("top");
        assertThat(ItemCatalog.placedLayer(all, 2)).isEqualTo("top1");
        assertThat(ItemCatalog.placedLayer(all, 3)).isEqualTo("top2");
        assertThat(ItemCatalog.placedLayer(all, 4)).isEqualTo("top2");
        assertThat(ItemCatalog.placedLayer(all, 6)).isEqualTo("top");
    }
}
