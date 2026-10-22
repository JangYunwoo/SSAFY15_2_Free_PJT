package com.ssafy.seoulisland.farm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.property.PropertyEconomyService;
import com.ssafy.seoulisland.property.PropertyService;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * V53 농사 마이그레이션: 농장섬 필지 · 텃밭 테이블 제약 · 원장 사유.
 * 부동산 코드를 고치지 않고도 FARM 필지를 기존 구매 경로로 살 수 있는지도 본다.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class FarmMigrationTest {

    @Autowired JdbcTemplate jdbc;
    @Autowired PropertyService properties;
    @Autowired PropertyEconomyService economy;
    @Autowired CropCatalog crops;

    UUID account;
    UUID player;

    @BeforeEach
    void player() {
        account = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts (id, role, status) VALUES (?, 'USER', 'ACTIVE')", account);
        player = UUID.randomUUID();
        jdbc.update("INSERT INTO players (id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 20000)",
                player, account, "f" + player.toString().substring(0, 8));
    }

    @Test
    void historic_plot_rows_stay_disabled_and_only_the_whole_island_is_for_sale() {
        List<Map<String, Object>> rows = jdbc.queryForList("""
            SELECT parcel_code, district, property_class, exterior_style, development_stage, base_price, sale_status,
                   (SELECT count(*) FROM property_price_history h WHERE h.parcel_id = pp.id) AS history
            FROM property_parcels pp WHERE parcel_code LIKE 'FARMISLAND-F%' ORDER BY parcel_code""");
        assertThat(rows).extracting(r -> r.get("parcel_code"))
            .containsExactly("FARMISLAND-F01", "FARMISLAND-F02", "FARMISLAND-F03", "FARMISLAND-F04",
                             "FARMISLAND-F05", "FARMISLAND-F06", "FARMISLAND-F07", "FARMISLAND-F08");
        for (var r : rows) {
            assertThat(r.get("district")).isEqualTo("농장섬");
            assertThat(r.get("property_class")).isEqualTo("FARM");
            assertThat(r.get("exterior_style")).isEqualTo("FARM");
            assertThat(r.get("development_stage")).isEqualTo("BUILT");
            assertThat(r.get("base_price")).isEqualTo(500L);
            assertThat(r.get("sale_status")).isEqualTo("DISABLED");
            assertThat((Long) r.get("history")).as("V44 트리거가 시세 이력을 남김").isGreaterThanOrEqualTo(1);
        }
        Map<String, Object> config = jdbc.queryForMap("SELECT * FROM property_class_configs WHERE property_class = 'FARM'");
        assertThat(config.get("display_name")).isEqualTo("농장섬");
        assertThat(config.get("income_per_minute")).isEqualTo(0L);
        assertThat(config.get("maintenance_per_minute")).isEqualTo(0L);
        assertThat(config.get("garage_slots")).isEqualTo(0);
    }

    @Test
    void the_coin_reason_check_matches_the_enum_exactly() {
        String def = jdbc.queryForObject(
            "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'ck_coin_transaction_reason'", String.class);
        Set<String> allowed = new TreeSet<>();
        Matcher m = Pattern.compile("'([A-Z_]+)'").matcher(def);
        while (m.find()) allowed.add(m.group(1));
        Set<String> enumValues = Arrays.stream(CoinReasonType.values()).map(Enum::name).collect(Collectors.toCollection(TreeSet::new));
        assertThat(allowed).isEqualTo(enumValues).contains("FARM_SEED_BUY", "FARM_CROP_SELL", "FARM_EXPAND");
    }

    @Test
    void a_farm_parcel_is_bought_through_the_unchanged_property_purchase_path() {
        UUID parcel = jdbc.queryForObject("""
            SELECT id FROM property_parcels pp WHERE parcel_code = 'FARMISLAND'
              AND NOT EXISTS (SELECT 1 FROM property_instances pi WHERE pi.parcel_id = pp.id AND pi.released_at IS NULL)
            ORDER BY parcel_code LIMIT 1""", UUID.class);
        var result = properties.purchase(account, parcel, "farm-buy-" + UUID.randomUUID());
        assertThat(result.status()).isEqualTo(201);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, player)).isEqualTo(8000L);
        assertThat(jdbc.queryForObject(
            "SELECT reason_type FROM coin_transactions WHERE player_id = ? ORDER BY created_at DESC LIMIT 1", String.class, player))
            .isEqualTo("PROPERTY_BUY");
        @SuppressWarnings("unchecked")
        var mine = (List<Map<String, Object>>) economy.mine(account).get("items");
        assertThat(mine).anySatisfy(p -> {
            assertThat(p.get("propertyClass")).isEqualTo("FARM");
            assertThat(p.get("exteriorStyle")).isEqualTo("FARM_ISLAND");
        });
    }

    @Test
    void farm_tables_reject_impossible_plot_states() {
        UUID asset = farmInstance(4);
        jdbc.update("INSERT INTO farm_plots (property_asset_id, slot_index) VALUES (?, 0)", asset);
        jdbc.update("INSERT INTO farm_plots (property_asset_id, slot_index, crop_code, stage, planted_at) VALUES (?, 1, 'LETTUCE', 2, now())", asset);

        assertThatThrownBy(() -> jdbc.update("INSERT INTO farm_plots (property_asset_id, slot_index, stage) VALUES (?, 2, 1)", asset))
            .as("빈 칸은 단계 0").isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("INSERT INTO farm_plots (property_asset_id, slot_index, stage_ready_at) VALUES (?, 3, now())", asset))
            .as("빈 칸은 타이머 없음").isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("INSERT INTO farm_plots (property_asset_id, slot_index, crop_code) VALUES (?, 4, 'LETTUCE')", asset))
            .as("심은 칸은 심은 시각이 있음").isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("INSERT INTO farm_plots (property_asset_id, slot_index) VALUES (?, 12)", asset))
            .as("칸 번호 0 ~ 11").isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("INSERT INTO farm_plots (property_asset_id, slot_index) VALUES (?, 0)", asset))
            .as("같은 칸 두 번").isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("UPDATE farm_instances SET plot_count = 13 WHERE owned_asset_id = ?", asset))
            .as("최대 12칸").isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("INSERT INTO farm_plots (property_asset_id, slot_index) VALUES (?, 0)", UUID.randomUUID()))
            .as("텃밭 없이 칸 없음").isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void schema_plot_limit_and_exterior_style_agree_with_the_catalog() {
        assertThat(crops.rules().maxPlots()).isLessThanOrEqualTo(CropCatalog.MAX_PLOTS_LIMIT);
        assertThatThrownBy(() -> jdbc.update("UPDATE property_parcels SET exterior_style = 'BARN' WHERE parcel_code = 'FARMISLAND-F02'"))
            .isInstanceOf(DataIntegrityViolationException.class);
        // 카탈로그 작물 코드가 crop_code 칸 크기에 들어간다
        for (var crop : crops.all()) {
            UUID asset = farmInstance(1);
            jdbc.update("INSERT INTO farm_plots (property_asset_id, slot_index, crop_code, planted_at) VALUES (?, 0, ?, now())", asset, crop.code());
        }
    }

    /** 부동산 구매 없이 FK 만 맞춘 텃밭 하나. */
    private UUID farmInstance(int plots) {
        UUID asset = UUID.randomUUID();
        UUID parcel = jdbc.queryForObject("SELECT id FROM property_parcels WHERE parcel_code = 'FARMISLAND-F08'", UUID.class);
        jdbc.update("INSERT INTO owned_assets (id, asset_type, owner_player_id, lifecycle_status) VALUES (?, 'PROPERTY', ?, 'BURNED')", asset, player);
        jdbc.update("INSERT INTO property_instances (owned_asset_id, parcel_id, property_type, purchase_price, released_at) VALUES (?, ?, 'STUDIO', 500, now())",
                asset, parcel);
        jdbc.update("INSERT INTO farm_instances (owned_asset_id, plot_count) VALUES (?, ?)", asset, plots);
        return asset;
    }
}
