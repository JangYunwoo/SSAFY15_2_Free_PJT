package com.ssafy.seoulisland.shop;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import java.util.List;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

// 가구 층(mount) · 벽걸이 틈 (frontend furnitureMount.js wallGap 과 같은 식)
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
        assertThat(CATALOG.item("cream_crochet_rug").clashes(CATALOG.item("white_lace_rug"))).isFalse();
        assertThat(CATALOG.item("cream_crochet_rug").clashes(CATALOG.item("cream_sofa"))).isFalse();
        assertThat(CATALOG.item("cream_sofa").clashes(CATALOG.item("cream_sofa"))).isTrue();
        assertThat(CATALOG.item("sage_gingham_window").wallMount()).isTrue();
    }

    @Test
    void 예전_가구는_없음() {
        for (String id : List.of("sofa_mint", "table_round", "chair_wood", "bed_pink", "lamp_floor", "shelf_book", "plant_pot", "rug_round",
                "tv_retro", "piano", "fridge", "cushion"))
            assertThat(CATALOG.all()).as(id).noneMatch(i -> i.id().equals(id));
        assertThat(CATALOG.all().stream().filter(i -> i.furnitureKind() && !i.reward()).count()).isEqualTo(28); // 가구점 25종 + 창문 · 러그 3종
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
}
