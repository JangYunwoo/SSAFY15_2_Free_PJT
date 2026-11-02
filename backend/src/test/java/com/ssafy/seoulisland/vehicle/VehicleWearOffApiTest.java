package com.ssafy.seoulisland.vehicle;

import static com.ssafy.seoulisland.support.CustomizationFixtures.key;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.CustomizationFixtures;
import com.ssafy.seoulisland.support.CustomizationFixtures.Player;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 플래그 기본값(꺼짐, 고나현 합의 전): 마모 없음 · 감속 없음 · 정비소 409 · 2대째 등록세 없음 (13번 10장 #9).
 * VehicleModelApiTest 와 같은 설정이라 같은 스프링 컨텍스트를 쓴다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class VehicleWearOffApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired VehicleWear wear;

    @Test
    @DisplayName("꺼짐: 판이 끝나도 내구도 · 기록이 생기지 않고, 정비소 목록 비어 있음 · 수리 409, 2대째 구매에 등록세 없음")
    void 꺼짐() {
        assertThat(wear.wearEnabled()).isFalse();
        assertThat(wear.taxEnabled()).isFalse();
        CustomizationFixtures fx = new CustomizationFixtures(new ApiClient(port), jdbc);
        Player me = fx.newPlayer();
        jdbc.update("UPDATE players SET coin_balance = 100000 WHERE id = ?::uuid", me.id());
        assertThat(fx.call(me, "POST", "/api/v1/me/vehicle-models/super-italia/purchase", null, key()).status()).isEqualTo(201);
        UUID template = jdbc.queryForObject("SELECT id FROM vehicle_templates WHERE code = 'seoul-car' AND version = 1", UUID.class);
        UUID car = jdbc.queryForObject("""
                INSERT INTO owned_assets (asset_type, owner_player_id, creator_player_id, lifecycle_status)
                VALUES ('VEHICLE', ?::uuid, ?::uuid, 'ACTIVE') RETURNING id""", UUID.class, me.id(), me.id());
        jdbc.update("INSERT INTO vehicle_instances (owned_asset_id, vehicle_template_id, model_code) VALUES (?, ?, 'super-italia')", car, template);
        jdbc.update("""
                INSERT INTO player_vehicle_selections(player_id, world_id, vehicle_asset_id, updated_at)
                SELECT ?::uuid, id, ?, now() FROM worlds ORDER BY id LIMIT 1
                ON CONFLICT (player_id, world_id) DO UPDATE SET vehicle_asset_id = EXCLUDED.vehicle_asset_id
                """, me.id(), car);

        for (int i = 0; i < 12; i++) wear.raceFinished(UUID.fromString(me.id()), "off:" + i);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM vehicle_wear_events WHERE player_id = ?::uuid", Long.class, me.id())).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM vehicle_durability WHERE owned_asset_id = ?", Long.class, car)).isZero();

        // 예전 행이 남아 있어도 꺼져 있으면 감속 없음
        jdbc.update("INSERT INTO vehicle_durability(owned_asset_id, durability) VALUES (?, 50)", car);
        assertThat(wear.speedFactor(car)).isEqualTo(1.0);
        Res list = fx.get(me, "/api/v1/me/vehicles/durability");
        assertThat(list.status()).isEqualTo(200);
        assertThat(list.body().get("enabled")).isEqualTo(false);
        assertThat(list.list("items")).isEmpty();
        long before = jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?::uuid", Long.class, me.id());
        Res repair = fx.call(me, "POST", "/api/v1/me/vehicles/" + car + "/repair", Map.of("cost", 1), key());
        assertThat(repair.status()).isEqualTo(409);
        assertThat(repair.code()).isEqualTo("VEHICLE_WEAR_DISABLED");
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?::uuid", Long.class, me.id())).isEqualTo(before);

        // 2대째 구매: 세금 없음 (은퇴 모델을 잠깐 판매로)
        String second = jdbc.queryForList("""
                SELECT model_code FROM vehicle_models WHERE NOT starter AND status = 'RETIRED' AND model_code NOT IN ('super-italia', 'racing-f1')
                ORDER BY model_code LIMIT 1""", String.class).stream().findFirst().orElse(null);
        if (second == null) return;
        jdbc.update("UPDATE vehicle_models SET status = 'ACTIVE' WHERE model_code = ?", second);
        try {
            Res ok = fx.call(me, "POST", "/api/v1/me/vehicle-models/" + second + "/purchase", null, key());
            assertThat(ok.status()).as("%s", ok.body()).isEqualTo(201);
            assertThat(((Number) ok.body().get("registrationTax")).longValue()).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id = ?::uuid AND reason_type = 'VEHICLE_REGISTRATION'",
                    Long.class, me.id())).isZero();
        } finally {
            jdbc.update("UPDATE vehicle_models SET status = 'RETIRED' WHERE model_code = ?", second);
        }
    }
}
