package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import javax.sql.DataSource;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import com.ssafy.seoulisland.property.PropertyIncome;

/**
 * V29 부동산 경제 마이그레이션을 V28 상태의 운영 비슷한 데이터 위에서 올린다. 별도 임시 스키마만 쓴다.
 * 기존 소유 부동산·차량·이전 기록 보존, 이전 유형별 null 조합 감사, NOT VALID → VALIDATE, 커서 backfill(소급 없음),
 * property_instances PK 를 대상으로 한 주차 FK 를 확인한다.
 */
@Tag("postgres")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test", "local"})
@org.springframework.test.context.ContextConfiguration(initializers = com.ssafy.seoulisland.support.PostgresInitializer.class)
class PropertyEconomyMigrationPostgresTest {
    @Autowired DataSource source;

    static final String P1 = "30000000-0000-0000-0000-000000000011", P2 = "30000000-0000-0000-0000-000000000012";
    static final String HOUSE = "30000000-0000-0000-0000-000000000021", OLD_HOUSE = "30000000-0000-0000-0000-000000000022";
    static final String CAR1 = "30000000-0000-0000-0000-000000000031", CAR2 = "30000000-0000-0000-0000-000000000032";

    Flyway flyway(String schema, String target) {
        // V40 creates a pg_temp function: each schema replay needs a new session,
        // rather than inheriting temporary objects from the application pool.
        var postgres = com.ssafy.seoulisland.support.PostgresInitializer.container();
        return Flyway.configure().dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
                .schemas(schema).defaultSchema(schema).target(target).load();
    }

    /** V26 까지 쓰던 코드가 남길 수 있는 데이터. 이전 기록은 기존 코드가 쓰는 모든 유형·null 조합을 넣는다. */
    void seedV26(Connection c) throws Exception {
        try (var sql = c.createStatement()) {
            sql.execute("INSERT INTO accounts(id) VALUES ('30000000-0000-0000-0000-000000000001'),('30000000-0000-0000-0000-000000000002')");
            sql.execute("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES ('" + P1 + "','30000000-0000-0000-0000-000000000001','mig-owner',500),"
                    + "('" + P2 + "','30000000-0000-0000-0000-000000000002','mig-other',0)");
            // 10일 전에 산 집 (소급 수익이 생기면 안 된다) · 압류로 끝난 옛 집
            sql.execute("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES ('" + HOUSE + "','PROPERTY','" + P1 + "','ACTIVE'),"
                    + "('" + OLD_HOUSE + "','PROPERTY','" + P1 + "','BURNED')");
            sql.execute("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price,created_at) VALUES "
                    + "('" + HOUSE + "','50000000-0000-0000-0000-000000000201','DELUXE',3000,now()-interval '10 days'),"
                    + "('" + OLD_HOUSE + "','50000000-0000-0000-0000-000000000101','STUDIO',1500,now()-interval '20 days')");
            sql.execute("UPDATE property_instances SET released_at=now()-interval '5 days' WHERE owned_asset_id='" + OLD_HOUSE + "'");
            sql.execute("INSERT INTO space_instances(id,property_asset_id) VALUES (gen_random_uuid(),'" + HOUSE + "'),(gen_random_uuid(),'" + OLD_HOUSE + "')");
            // 기존 차 2대 (기본 한도 1 을 넘는 초과 보유)
            sql.execute("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status,tradable) VALUES ('" + CAR1 + "','VEHICLE','" + P1 + "','ACTIVE',true),"
                    + "('" + CAR2 + "','VEHICLE','" + P1 + "','ACTIVE',true)");
            sql.execute("INSERT INTO vehicle_instances(owned_asset_id,vehicle_template_id) SELECT a, (SELECT id FROM vehicle_templates LIMIT 1) FROM unnest(ARRAY['" + CAR1 + "'::uuid,'" + CAR2 + "'::uuid]) a");
            sql.execute("INSERT INTO asset_transfers(asset_id,from_player_id,to_player_id,transfer_type) VALUES "
                    + "('" + HOUSE + "',NULL,'" + P1 + "','CREATE'),"
                    + "('" + OLD_HOUSE + "',NULL,'" + P1 + "','CREATE'),"
                    + "('" + CAR1 + "',NULL,'" + P2 + "','CREATE'),"
                    + "('" + CAR1 + "','" + P2 + "','" + P1 + "','PURCHASE'),"
                    + "('" + CAR2 + "',NULL,'" + P1 + "','CREATE'),"
                    + "('" + CAR2 + "','" + P1 + "','" + P2 + "','GIFT'),"
                    + "('" + CAR2 + "',NULL,'" + P1 + "','ADMIN_RECOVERY'),"
                    + "('" + CAR2 + "','" + P2 + "','" + P1 + "','ADMIN_RECOVERY')");
        }
    }

    @Test void upgrading_v26_keeps_owned_property_vehicles_and_transfers() throws Exception {
        String schema = "propeco_" + UUID.randomUUID().toString().replace("-", "");
        flyway(schema, "28").migrate();
        try (Connection c = source.getConnection()) {
            String original = c.getSchema();
            try {
                c.setSchema(schema);
                seedV26(c);
                // 감사: V27 전 이전 유형별 null 조합
                assertThat(rows(c, "SELECT transfer_type||':'||(from_player_id IS NULL)||':'||(to_player_id IS NULL)||':'||count(*) FROM asset_transfers GROUP BY transfer_type, from_player_id IS NULL, to_player_id IS NULL ORDER BY 1"))
                        .containsExactly("ADMIN_RECOVERY:false:false:1", "ADMIN_RECOVERY:true:false:1", "CREATE:true:false:4", "GIFT:false:false:1", "PURCHASE:false:false:1");
                List<String> tables = List.of("players", "owned_assets", "asset_transfers", "space_instances");
                Map<String, List<String>> before = new HashMap<>();
                for (String t : tables) before.put(t, rows(c, "SELECT to_jsonb(t)::text FROM " + t + " t ORDER BY 1"));
                Instant migratedFrom = Instant.parse(rows(c, "SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')").get(0));

                assertThat(flyway(schema, "29").migrate().migrationsExecuted).isEqualTo(1);

                for (String t : tables) assertThat(rows(c, "SELECT to_jsonb(t)::text FROM " + t + " t ORDER BY 1")).as(t).isEqualTo(before.get(t));
                assertThat(rows(c, "SELECT property_type||'>'||property_class FROM property_parcels ORDER BY sort_order"))
                        .containsExactly("STUDIO>SMALL_GARAGE", "STUDIO>SMALL_GARAGE", "DELUXE>WORKSHOP", "DELUXE>WORKSHOP", "PENTHOUSE>SHOP");
                assertThat(rows(c, "SELECT property_class||':'||garage_slots||':'||hourly_income||':'||hourly_maintenance||':'||sell_rate_bp||':'||sell_fee_bp||':'||offline_cap_hours FROM property_class_configs ORDER BY 1"))
                        .containsExactly("SHOP:1:40:15:9000:500:24", "SMALL_GARAGE:2:0:0:9000:500:24", "WORKSHOP:4:12:6:9000:500:24");
                assertThat(rows(c, "SELECT is_nullable FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='property_parcels' AND column_name='property_class'")).containsExactly("NO");

                // 커서 backfill: 지금 시각. 10일 보유했어도 소급 수익 0
                Instant cursor = Instant.parse(rows(c, "SELECT to_char(income_calculated_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') FROM property_instances WHERE owned_asset_id='" + HOUSE + "'").get(0));
                Instant dbNow = Instant.parse(rows(c, "SELECT to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')").get(0));
                assertThat(cursor).isAfterOrEqualTo(migratedFrom.minusSeconds(1));
                assertThat(PropertyIncome.claimable(cursor, dbNow, 12, 6, 24, true)).isZero();
                assertThat(rows(c, "SELECT count(*)::text FROM property_instances WHERE income_calculated_at IS NULL")).containsExactly("0");

                // 차: 그대로, 주차 없음, 버전 0. 초과 보유도 지우지 않는다
                assertThat(rows(c, "SELECT owned_asset_id||':'||(parked_property_asset_id IS NULL)||':'||row_version FROM vehicle_instances ORDER BY 1"))
                        .containsExactly(CAR1 + ":true:0", CAR2 + ":true:0");

                // 주차 FK 는 property_instances PK(owned_asset_id) 를 가리키고 삭제를 막는다(RESTRICT)
                assertThat(rows(c, """
                        SELECT confrelid::regclass::text||':'||confdeltype::text FROM pg_constraint
                        WHERE conname='fk_vehicle_instance_parked_property' AND connamespace=current_schema()::regnamespace
                        """)).containsExactly("property_instances:r");
                assertThat(rows(c, """
                        SELECT contype::text||':'||pg_get_constraintdef(oid) FROM pg_constraint
                        WHERE conrelid='property_instances'::regclass AND contype='p'
                        """)).containsExactly("p:PRIMARY KEY (owned_asset_id)");

                // 이전 유형 제약: 검증까지 끝났고, SALE 은 받는 사람 없음만 허용
                assertThat(rows(c, "SELECT convalidated::text FROM pg_constraint WHERE conname='ck_asset_transfer_parties' AND connamespace=current_schema()::regnamespace")).containsExactly("true");
                try (var sql = c.createStatement()) {
                    sql.execute("INSERT INTO asset_transfers(asset_id,from_player_id,to_player_id,transfer_type) VALUES ('" + HOUSE + "','" + P1 + "',NULL,'SALE')");
                }
                assertThatThrownBy(() -> { try (var sql = c.createStatement()) {
                    sql.execute("INSERT INTO asset_transfers(asset_id,from_player_id,to_player_id,transfer_type) VALUES ('" + HOUSE + "','" + P1 + "','" + P2 + "','SALE')"); } })
                        .hasMessageContaining("ck_asset_transfer_parties");
                assertThatThrownBy(() -> { try (var sql = c.createStatement()) {
                    sql.execute("INSERT INTO asset_transfers(asset_id,from_player_id,to_player_id,transfer_type) VALUES ('" + HOUSE + "',NULL,'" + P2 + "','PURCHASE')"); } })
                        .hasMessageContaining("ck_asset_transfer_parties");
                // 원장: PROPERTY_INCOME 사유 · INCOME_CREDIT 다리
                try (var sql = c.createStatement()) {
                    sql.execute("INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type,leg_type) VALUES ('" + P1 + "',6,506,'PROPERTY_INCOME','INCOME_CREDIT')");
                }

                // 불변 조건 감사: 차 소유자 ≠ 주차 부동산 소유자 0건
                assertThat(rows(c, """
                        SELECT count(*)::text FROM vehicle_instances vi JOIN owned_assets v ON v.id=vi.owned_asset_id
                        JOIN owned_assets p ON p.id=vi.parked_property_asset_id WHERE v.owner_player_id <> p.owner_player_id
                        """)).containsExactly("0");
            } finally { c.setSchema(original); }
        } finally { drop(schema); }
    }

    @Test void a_legacy_row_breaking_the_transfer_rules_stops_the_whole_migration() throws Exception {
        String schema = "propeco_bad_" + UUID.randomUUID().toString().replace("-", "");
        flyway(schema, "28").migrate();
        try (Connection c = source.getConnection()) {
            String original = c.getSchema();
            try {
                c.setSchema(schema);
                seedV26(c);
                try (var sql = c.createStatement()) { // V1 이 막지 않던 조합: 받는 사람이 있는 SALE
                    sql.execute("INSERT INTO asset_transfers(asset_id,from_player_id,to_player_id,transfer_type) VALUES ('" + CAR1 + "','" + P1 + "','" + P2 + "','SALE')");
                }
                assertThatThrownBy(() -> flyway(schema, "29").migrate()).hasMessageContaining("ck_asset_transfer_parties");
                assertThat(rows(c, "SELECT max(version::int)::text FROM flyway_schema_history WHERE success")).containsExactly("28");
                assertThat(rows(c, "SELECT coalesce(to_regclass('property_class_configs')::text,'none')")).containsExactly("none");
                assertThat(rows(c, "SELECT is_nullable FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='asset_transfers' AND column_name='to_player_id'")).containsExactly("NO");
            } finally { c.setSchema(original); }
        } finally { drop(schema); }
    }

    void drop(String schema) throws Exception {
        try (Connection c = source.getConnection(); var sql = c.createStatement()) { sql.execute("DROP SCHEMA " + schema + " CASCADE"); }
    }

    @Test void minute_upgrade_preserves_accrued_value_fractional_progress_and_wallet() throws Exception {
        String schema = "propminute_" + UUID.randomUUID().toString().replace("-", "");
        flyway(schema, "44").migrate();
        try (Connection c = source.getConnection()) {
            String original = c.getSchema();
            try {
                c.setSchema(schema);
                seedV26(c);
                try (var sql = c.createStatement()) {
                    sql.execute("UPDATE property_instances SET income_calculated_at=clock_timestamp()-interval '90 minutes' WHERE owned_asset_id='" + HOUSE + "'");
                    sql.execute("UPDATE property_instances SET released_at=NULL,income_calculated_at=clock_timestamp()-interval '30 hours' WHERE owned_asset_id='" + OLD_HOUSE + "'");
                }
                var balances = rows(c, "SELECT id||':'||coin_balance FROM players ORDER BY id");
                var ledger = rows(c, "SELECT to_jsonb(t)::text FROM coin_transactions t ORDER BY 1");
                var assets = rows(c, "SELECT to_jsonb(t)::text FROM owned_assets t ORDER BY 1");

                assertThat(flyway(schema, "45").migrate().migrationsExecuted).isEqualTo(1);

                assertThat(rows(c, "SELECT id||':'||coin_balance FROM players ORDER BY id")).isEqualTo(balances);
                assertThat(rows(c, "SELECT to_jsonb(t)::text FROM coin_transactions t ORDER BY 1")).isEqualTo(ledger);
                assertThat(rows(c, "SELECT to_jsonb(t)::text FROM owned_assets t ORDER BY 1")).isEqualTo(assets);
                assertThat(rows(c, "SELECT income_per_minute||':'||maintenance_per_minute||':'||offline_cap_minutes FROM property_class_configs WHERE property_class='WORKSHOP'"))
                        .containsExactly("12:6:24");
                try (var sql = c.createStatement(); var rs = sql.executeQuery("SELECT income_calculated_at,clock_timestamp() FROM property_instances WHERE owned_asset_id='" + HOUSE + "'")) {
                    rs.next();
                    Instant cursor = rs.getTimestamp(1).toInstant(), now = rs.getTimestamp(2).toInstant();
                    assertThat(java.time.Duration.between(cursor, now).toMillis()).isBetween(89_000L, 93_000L);
                    var settlement = PropertyIncome.settle(cursor, now, 12, 6, 24, true);
                    assertThat(settlement.wholeMinutes()).isEqualTo(1);
                    assertThat(settlement.amount()).as("old 1.5 hours remains one payout, never 24 retroactive payouts").isEqualTo(6);
                    assertThat(java.time.Duration.between(settlement.cursor(), now).toMillis()).isBetween(29_000L, 33_000L);
                }
                assertThat(Double.parseDouble(rows(c, "SELECT EXTRACT(EPOCH FROM(clock_timestamp()-income_calculated_at))::text FROM property_instances WHERE owned_asset_id='" + OLD_HOUSE + "'").get(0)))
                        .as("30 old hours are capped to 24 new minutes").isBetween(1440.0, 1444.0);
            } finally { c.setSchema(original); }
        } finally { drop(schema); }
    }

    @Test void development_upgrade_preserves_casino_and_vehicle_ledger_reasons() throws Exception {
        String schema = "propdev_" + UUID.randomUUID().toString().replace("-", "");
        flyway(schema, "42").migrate();
        try (Connection c = source.getConnection()) {
            String original = c.getSchema();
            try {
                c.setSchema(schema);
                seedV26(c);
                try (var sql = c.createStatement()) {
                    for (String reason : List.of("CASINO_BET", "CASINO_PRIZE", "VEHICLE_MODEL_PURCHASE")) {
                        sql.execute("INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type) VALUES ('" + P1 + "',1,500,'" + reason + "')");
                    }
                }
                var before = rows(c, "SELECT to_jsonb(t)::text FROM coin_transactions t ORDER BY 1");
                assertThat(flyway(schema, "43").migrate().migrationsExecuted).isEqualTo(1);
                assertThat(rows(c, "SELECT to_jsonb(t)::text FROM coin_transactions t ORDER BY 1")).isEqualTo(before);
                try (var sql = c.createStatement()) {
                    sql.execute("INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type) VALUES ('" + P1 + "',-1,499,'PROPERTY_BUILD')");
                }
            } finally { c.setSchema(original); }
        } finally { drop(schema); }
    }

    @Test void catalog_upgrade_preserves_owned_records_and_accrued_value() throws Exception {
        String schema = "catalogmig_" + UUID.randomUUID().toString().replace("-", "");
        flyway(schema, "47").migrate();
        try (Connection c = source.getConnection()) {
            String original = c.getSchema();
            try {
                c.setSchema(schema);
                seedV26(c);
                try (var sql = c.createStatement()) {
                    sql.execute("UPDATE property_instances SET parcel_id=(SELECT id FROM property_parcels WHERE parcel_code='JONGNO-301'),property_type='PENTHOUSE',income_calculated_at=now()-interval '10 minutes' WHERE owned_asset_id='" + HOUSE + "'");
                    sql.execute("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES ('30000000-0000-0000-0000-000000000099','PROPERTY','" + P1 + "','ACTIVE')");
                    sql.execute("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price,income_calculated_at) SELECT '30000000-0000-0000-0000-000000000099',id,'STUDIO',2500,now()-interval '1 day' FROM property_parcels WHERE parcel_code='GARDEN-HOME'");
                    sql.execute("INSERT INTO space_instances(id,property_asset_id) VALUES(gen_random_uuid(),'30000000-0000-0000-0000-000000000099')");
                    sql.execute("INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type) VALUES ('" + P1 + "',500,500,'MIGRATION_OPENING_BALANCE')");
                }
                Map<String,List<String>> before = new HashMap<>();
                for (String table : List.of("players","owned_assets","space_instances","coin_transactions","asset_transfers"))
                    before.put(table,rows(c,"SELECT to_jsonb(t)::text FROM " + table + " t ORDER BY 1"));
                double oldValue=Double.parseDouble(rows(c,"SELECT EXTRACT(EPOCH FROM(now()-pi.income_calculated_at))*(pc.income_per_minute-pc.maintenance_per_minute)/60 FROM property_instances pi JOIN property_parcels pp ON pp.id=pi.parcel_id JOIN property_class_configs pc ON pc.property_class=pp.property_class WHERE pi.owned_asset_id='" + HOUSE + "'").get(0));

                assertThat(flyway(schema,"48").migrate().migrationsExecuted).isEqualTo(1);

                for (var entry : before.entrySet())
                    assertThat(rows(c,"SELECT to_jsonb(t)::text FROM " + entry.getKey() + " t ORDER BY 1")).as(entry.getKey()).isEqualTo(entry.getValue());
                double newValue=Double.parseDouble(rows(c,"SELECT EXTRACT(EPOCH FROM(now()-income_calculated_at))*28/60 FROM property_instances WHERE owned_asset_id='" + HOUSE + "'").get(0));
                assertThat(newValue).as("accrued monetary progress survives the 25-to-28 rate cutover").isBetween(oldValue,oldValue+3);
                assertThat(Double.parseDouble(rows(c,"SELECT EXTRACT(EPOCH FROM(now()-income_calculated_at)) FROM property_instances WHERE owned_asset_id='30000000-0000-0000-0000-000000000099'").get(0)))
                        .as("a previously zero-income home receives no retroactive payout").isBetween(0.0,5.0);
            } finally { c.setSchema(original); }
        } finally { drop(schema); }
    }

    private List<String> rows(Connection c, String query) throws Exception {
        List<String> result = new ArrayList<>();
        try (var s = c.createStatement(); var rs = s.executeQuery(query)) { while (rs.next()) result.add(rs.getString(1)); }
        return result;
    }
}
