package com.ssafy.seoulisland.farm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.farm.CropCatalog.ItemRole;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** shared/crops.json 읽기와 시작 검증 (DB 없이). */
class CropCatalogTest {
    static final JsonMapper JSON = JsonMapper.builder().build();

    static CropCatalog real() throws Exception { return new CropCatalog(JSON); }

    /** 실제 파일을 복사해 한 군데만 망가뜨린다. */
    static ObjectNode copy() throws Exception {
        try (var in = CropCatalogTest.class.getClassLoader().getResourceAsStream("crops.json")) {
            return (ObjectNode) JSON.readTree(in);
        }
    }

    static ObjectNode lettuce(ObjectNode root) { return (ObjectNode) root.path("crops").get(0); }

    static void assertInvalid(ObjectNode root, String messagePart) {
        assertThatThrownBy(() -> new CropCatalog(root)).isInstanceOf(IllegalStateException.class).hasMessageContaining(messagePart);
    }

    @Test void the_shared_file_loads_three_crops_with_production_timings() throws Exception {
        var c = real();
        assertThat(c.all()).extracting(CropCatalog.Crop::code).containsExactly("LETTUCE", "TOMATO", "STRAWBERRY");
        var lettuce = c.crop("LETTUCE");
        assertThat(lettuce.stages()).containsExactly(120, 180, 240);
        assertThat(lettuce.seedPrice()).isEqualTo(20);
        assertThat(lettuce.sellPrice()).isEqualTo(45);
        assertThat(lettuce.rare()).isNull();
        assertThat(c.crop("STRAWBERRY").rare().chanceBp()).isEqualTo(1000);
        // 시연 배속 6이면 상추 성장 합계 90초 (설계: 3분 시연 예산)
        assertThat(lettuce.stageSeconds().stream().mapToLong(s -> FarmGrowth.duration(s, 6)).sum()).isEqualTo(90);
    }

    @Test void stages_returns_a_fresh_array_so_callers_cannot_change_the_catalog() throws Exception {
        var lettuce = real().crop("LETTUCE");
        lettuce.stages()[0] = 1;
        assertThat(lettuce.stages()[0]).isEqualTo(120);
    }

    @Test void unknown_crop_is_a_400() throws Exception {
        var c = real();
        for (String code : new String[] {"POTATO", null, "lettuce"}) {
            assertThatThrownBy(() -> c.crop(code)).isInstanceOf(ApiProblem.class)
                .satisfies(e -> assertThat(((ApiProblem) e).code()).isEqualTo("UNKNOWN_CROP"));
        }
    }

    @Test void only_crops_and_rare_crops_are_sellable_at_catalog_prices() throws Exception {
        var c = real();
        assertThat(c.sellPrice("CROP_LETTUCE")).isEqualTo(45);
        assertThat(c.sellPrice("CROP_GOLDEN_STRAWBERRY")).isEqualTo(400);
        for (String code : new String[] {"SEED_LETTUCE", "FERTILIZER", "FRUIT", "", null}) {
            assertThatThrownBy(() -> c.sellPrice(code)).isInstanceOf(ApiProblem.class)
                .satisfies(e -> {
                    assertThat(((ApiProblem) e).status()).isEqualTo(400);
                    assertThat(((ApiProblem) e).code()).isEqualTo("FARM_ITEM_NOT_SELLABLE");
                });
        }
    }

    @Test void item_definitions_cover_every_seed_crop_rare_item_and_the_fertilizer_once() throws Exception {
        var defs = real().itemDefinitions();
        assertThat(defs).hasSize(8);
        assertThat(defs).extracting(CropCatalog.ItemDef::code).doesNotHaveDuplicates()
            .contains("SEED_LETTUCE", "CROP_LETTUCE", "SEED_TOMATO", "CROP_TOMATO", "SEED_STRAWBERRY", "CROP_STRAWBERRY", "CROP_GOLDEN_STRAWBERRY", "FERTILIZER");
        var fertilizer = real().itemDefinition("FERTILIZER");
        assertThat(fertilizer.role()).isEqualTo(ItemRole.FERTILIZER);
        assertThat(fertilizer.basePrice()).isEqualTo(real().fertilizer().price()).isEqualTo(50);
        var seed = real().itemDefinition("SEED_LETTUCE");
        assertThat(seed.name()).isEqualTo("상추 씨앗");
        assertThat(seed.role()).isEqualTo(ItemRole.SEED);
        assertThat(seed.basePrice()).isEqualTo(20);
        assertThat(real().itemDefinition("CROP_GOLDEN_STRAWBERRY").role()).isEqualTo(ItemRole.RARE);
        assertThat(real().itemDefinition("CROP_GOLDEN_STRAWBERRY").cropCode()).isEqualTo("STRAWBERRY");
    }

    @Test void expansion_costs_400_to_2400_and_stops_at_sixteen_plots() throws Exception {
        var r = real().rules();
        assertThat(r.basePlots()).isEqualTo(4);
        assertThat(r.expandPrice(4)).isEqualTo(400);
        assertThat(r.expandPrice(6)).isEqualTo(800);
        assertThat(r.expandPrice(8)).isEqualTo(1200);
        assertThat(r.expandPrice(10)).isEqualTo(1600);
        assertThat(r.expandPrice(12)).isEqualTo(2000);
        assertThat(r.expandPrice(14)).isEqualTo(2400);
        assertThat(r.canExpand(14)).isTrue();
        assertThat(r.canExpand(16)).isFalse();
        assertThatThrownBy(() -> r.expandPrice(16)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test void farm_tower_lots_fill_sixteen_per_floor_from_the_bottom() throws Exception {
        var r = real().rules();
        assertThat(r.lotPrice()).isEqualTo(500);
        assertThat(r.lotsPerFloor()).isEqualTo(16);
        assertThat(new int[] {r.floorOf(1), r.floorOf(16), r.floorOf(17), r.floorOf(32), r.floorOf(33)}).containsExactly(1, 1, 2, 2, 3);
        assertThat(new int[] {r.indexOnFloor(1), r.indexOnFloor(16), r.indexOnFloor(17), r.indexOnFloor(34)}).containsExactly(1, 16, 1, 2);
    }

    @Test void empty_or_non_positive_stage_times_stop_the_server() throws Exception {
        var root = copy(); lettuce(root).set("stageSeconds", JSON.createArrayNode());
        assertInvalid(root, "LETTUCE.stageSeconds 가 비어 있어요");
        root = copy(); ((ArrayNode) lettuce(root).path("stageSeconds")).set(1, 0);
        assertInvalid(root, "0 보다 큰 정수");
        root = copy(); ((ArrayNode) lettuce(root).path("stageSeconds")).set(1, 1.5);
        assertInvalid(root, "0 보다 큰 정수");
    }

    @Test void rare_chance_outside_zero_to_ten_thousand_stops_the_server() throws Exception {
        var root = copy();
        ((ObjectNode) root.path("crops").get(2).path("rare")).put("chanceBp", 10_001);
        assertInvalid(root, "chanceBp");
        root = copy();
        ((ObjectNode) root.path("crops").get(2).path("rare")).put("chanceBp", -1);
        assertInvalid(root, "chanceBp");
    }

    @Test void duplicate_crop_or_item_codes_stop_the_server() throws Exception {
        var root = copy(); ((ObjectNode) root.path("crops").get(1)).put("code", "LETTUCE");
        assertInvalid(root, "작물 코드가 겹쳐요");
        root = copy(); ((ObjectNode) root.path("crops").get(1)).put("cropItem", "CROP_LETTUCE");
        assertInvalid(root, "아이템 코드가 겹쳐요: CROP_LETTUCE");
        root = copy(); ((ObjectNode) root.path("crops").get(1)).put("seedItem", "CROP_TOMATO");
        assertInvalid(root, "아이템 코드가 겹쳐요: CROP_TOMATO");
    }

    @Test void bad_prices_codes_and_farm_rules_stop_the_server() throws Exception {
        var root = copy(); lettuce(root).put("seedPrice", 0);
        assertInvalid(root, "seedPrice");
        root = copy(); lettuce(root).put("sellPrice", -1);
        assertInvalid(root, "sellPrice");
        root = copy(); lettuce(root).put("code", "lettuce");
        assertInvalid(root, "작물 코드 형식");
        root = copy(); lettuce(root).put("seedItem", "SEED LETTUCE");
        assertInvalid(root, "아이템 코드 형식");
        root = copy(); lettuce(root).remove("name");
        assertInvalid(root, "name");
        root = copy(); ((ObjectNode) root.path("farm")).put("maxPlots", 18);
        assertInvalid(root, "maxPlots");
        root = copy(); ((ObjectNode) root.path("farm")).put("expandStep", 5);
        assertInvalid(root, "expandStep");
        root = copy(); ((ObjectNode) root.path("farm")).put("expandPriceUnit", 0);
        assertInvalid(root, "expandPriceUnit");
        root = copy(); ((ObjectNode) root.path("farm")).put("lotPrice", 0);
        assertInvalid(root, "lotPrice");
        root = copy(); ((ObjectNode) root.path("farm")).put("lotsPerFloor", 17);
        assertInvalid(root, "lotsPerFloor");
        root = copy(); ((ObjectNode) root.path("farm")).remove("lotsPerFloor");
        assertInvalid(root, "lotsPerFloor");
        root = copy(); ((ObjectNode) root.path("fertilizer")).put("price", 0);
        assertInvalid(root, "fertilizer.price");
        root = copy(); ((ObjectNode) root.path("fertilizer")).put("item", "CROP_LETTUCE");
        assertInvalid(root, "아이템 코드가 겹쳐요: CROP_LETTUCE");
        root = copy(); ((ObjectNode) root).remove("fertilizer");
        assertInvalid(root, "fertilizer 가 없어요");
        root = copy(); root.set("crops", JSON.createArrayNode());
        assertInvalid(root, "crops 가 비어 있어요");
    }
}
