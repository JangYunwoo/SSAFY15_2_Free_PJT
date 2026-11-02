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

import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.ConnectionCallback;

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
    void historic_plot_rows_stay_disabled_and_the_farm_class_is_called_a_garden_plot() {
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
        assertThat(config.get("display_name")).as("V68: 농장 빌딩 텃밭").isEqualTo("텃밭");
        assertThat(config.get("income_per_minute")).isEqualTo(0L);
        assertThat(config.get("maintenance_per_minute")).isEqualTo(0L);
        assertThat(config.get("garage_slots")).isEqualTo(0);
    }

    @Test
    void v68_starts_the_farm_tower_without_the_retired_island_plots_and_stops_selling_the_whole_island() {
        assertThat(jdbc.queryForObject("""
            SELECT count(*) FROM farm_lots fl JOIN property_parcels pp ON pp.id = fl.parcel_id WHERE pp.parcel_code LIKE 'FARMISLAND-F%'""", Long.class))
            .as("V58 에서 환불로 끝난 섬 텃밭 8개는 빌딩 번호를 받지 않음").isZero();
        assertThat(jdbc.queryForObject("SELECT sale_status FROM property_parcels WHERE parcel_code = 'FARMISLAND'", String.class))
            .as("농장섬 전체 매매는 새로 팔지 않음").isEqualTo("DISABLED");
        UUID f01 = jdbc.queryForObject("SELECT id FROM property_parcels WHERE parcel_code = 'FARMISLAND-F01'", UUID.class);
        jdbc.update("INSERT INTO farm_lots (lot_no, parcel_id) VALUES (9998, ?)", f01);
        try {
            assertThatThrownBy(() -> jdbc.update("INSERT INTO farm_lots (lot_no, parcel_id) VALUES (9999, ?)", f01))
                .as("한 필지는 번호 하나").isInstanceOf(DataIntegrityViolationException.class);
        } finally {
            jdbc.update("DELETE FROM farm_lots WHERE lot_no = 9998");
        }
        assertThatThrownBy(() -> jdbc.update("INSERT INTO farm_lots (lot_no, parcel_id) VALUES (0, ?)", UUID.randomUUID()))
            .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void v68_stops_selling_housing_that_has_no_building_on_the_map() {
        List<Map<String, Object>> rows = jdbc.queryForList("""
            SELECT parcel_code, sale_status FROM property_parcels WHERE property_class IN ('HOME','APARTMENT','OFFICETEL') ORDER BY parcel_code""");
        Map<String, String> status = new java.util.TreeMap<>();
        for (var r : rows) status.put((String) r.get("parcel_code"), (String) r.get("sale_status"));
        for (String code : List.of("GARDEN-HOME", "BUKCHON-HOME", "HANNAM-HOME", "GANGNAM-OFFICE-601", "GANGNAM-OFFICE-602"))
            assertThat(status.get(code)).as(code + " 은 지도에 건물이 없음").isEqualTo("DISABLED");
        assertThat(status).as("종로 하늘아파트는 없앰 (V20261029061652)").doesNotContainKeys("JONGNO-301", "JONGNO-302", "JONGNO-501");
        assertThat(status.entrySet().stream().filter(e -> e.getKey().startsWith("SONGPA-APT") || e.getKey().startsWith("SONGPA-OFT")).map(Map.Entry::getValue).distinct().toList())
            .as("송파 아파트 · 오피스텔 세대는 계속 판매").containsExactly("AVAILABLE");
        // 송파 단독주택은 배치형 단독주택으로 바뀌며 판매 중지 (V20261026072951)
        for (String code : List.of("SONGPA-H1-101", "SONGPA-H2-101", "SONGPA-H3-101"))
            assertThat(status.get(code)).as(code).isEqualTo("DISABLED");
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
        // 시드 텃밭은 FarmApiTest 의 분양받기가 먼저 가져갈 수 있어, 같은 모양의 전용 필지를 만든다
        UUID parcel = UUID.randomUUID();
        jdbc.update("""
            INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,development_stage,exterior_style,furniture_allowance)
            VALUES(?,?,'테스트 텃밭','농장섬','STUDIO','FARM',500,4000,'BUILT','FARM','{}'::jsonb)""", parcel, "TM-" + parcel.toString().substring(0, 8));
        var result = properties.purchase(account, parcel, "farm-buy-" + UUID.randomUUID());
        assertThat(result.status()).isEqualTo(201);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, player)).isEqualTo(19500L);
        assertThat(jdbc.queryForObject(
            "SELECT reason_type FROM coin_transactions WHERE player_id = ? ORDER BY created_at DESC LIMIT 1", String.class, player))
            .isEqualTo("PROPERTY_BUY");
        @SuppressWarnings("unchecked")
        var mine = (List<Map<String, Object>>) economy.mine(account).get("items");
        assertThat(mine).anySatisfy(p -> {
            assertThat(p.get("propertyClass")).isEqualTo("FARM");
            assertThat(p.get("exteriorStyle")).isEqualTo("FARM");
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
        assertThatThrownBy(() -> jdbc.update("INSERT INTO farm_plots (property_asset_id, slot_index) VALUES (?, 16)", asset))
            .as("칸 번호 0 ~ 15").isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("INSERT INTO farm_plots (property_asset_id, slot_index) VALUES (?, 0)", asset))
            .as("같은 칸 두 번").isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("UPDATE farm_instances SET plot_count = 17 WHERE owned_asset_id = ?", asset))
            .as("최대 16칸").isInstanceOf(DataIntegrityViolationException.class);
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

    /**
     * 물 한 번 마이그레이션: 이미 심어 둔 칸의 stage_ready_at 을 "지금 단계 끝" → "다 자라는 시각" 으로 옮긴다.
     * 같은 연결의 임시 farm_plots(실제 표와 같은 모양)에 옛 상태를 넣고 마이그레이션 SQL 을 다시 돌려 본다.
     */
    @Test
    void single_watering_migration_moves_planted_plots_to_the_ripe_time() throws Exception {
        String sql = new String(new ClassPathResource("db/migration/V20261102023106__farm_single_watering.sql").getInputStream().readAllBytes(),
                java.nio.charset.StandardCharsets.UTF_8);
        jdbc.execute((ConnectionCallback<Void>) c -> {
            boolean auto = c.getAutoCommit();
            c.setAutoCommit(false);
            try (var st = c.createStatement()) {
                st.execute("CREATE TEMP TABLE farm_plots (LIKE farm_plots INCLUDING DEFAULTS) ON COMMIT DROP");
                st.execute("""
                    INSERT INTO farm_plots(property_asset_id, slot_index, crop_code, stage, stage_ready_at, planted_at) VALUES
                      ('00000000-0000-0000-0000-000000000001', 0, 'LETTUCE', 0, NULL, now()),
                      ('00000000-0000-0000-0000-000000000001', 1, 'LETTUCE', 0, timestamptz '2030-01-01 00:02:00+00', now()),
                      ('00000000-0000-0000-0000-000000000001', 2, 'STRAWBERRY', 1, NULL, now()),
                      ('00000000-0000-0000-0000-000000000001', 3, 'TOMATO', 2, timestamptz '2030-01-01 00:10:00+00', now()),
                      ('00000000-0000-0000-0000-000000000001', 4, 'MYSTERY', 1, NULL, now()),
                      ('00000000-0000-0000-0000-000000000001', 5, NULL, 0, NULL, NULL)
                    """);
                st.execute(sql);
                try (var rs = st.executeQuery("""
                        SELECT slot_index, stage_ready_at, extract(epoch FROM stage_ready_at - now())::bigint AS left_sec
                        FROM farm_plots ORDER BY slot_index""")) {
                    rs.next(); assertThat(rs.getObject(2)).as("첫 물 전: 그대로").isNull();
                    rs.next(); assertThat(rs.getObject(2, java.time.OffsetDateTime.class).toInstant())
                        .as("상추 1단계 끝 + 180 + 240").isEqualTo(java.time.Instant.parse("2030-01-01T00:09:00Z"));
                    rs.next(); assertThat(rs.getLong(3)).as("딸기 2단계 물 기다림: 지금부터 900 + 1200").isBetween(2090L, 2100L);
                    rs.next(); assertThat(rs.getObject(2, java.time.OffsetDateTime.class).toInstant())
                        .as("토마토 마지막 단계: 그대로").isEqualTo(java.time.Instant.parse("2030-01-01T00:10:00Z"));
                    rs.next(); assertThat(rs.getObject(2)).as("목록에 없는 작물: 그대로").isNull();
                    rs.next(); assertThat(rs.getObject(2)).as("빈 칸: 그대로").isNull();
                }
            } finally {
                c.rollback();
                c.setAutoCommit(auto);
            }
            return null;
        });
    }
}
