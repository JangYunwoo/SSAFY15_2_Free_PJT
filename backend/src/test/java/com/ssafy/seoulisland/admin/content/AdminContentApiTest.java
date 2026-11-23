package com.ssafy.seoulisland.admin.content;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.util.List;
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

/** 콘텐츠 신고 탭: 그린 차 숨기기 · 되돌리기 (감사 · 주인 메일 · 섬 공유에서 빠짐) · 레이스 시즌 목록 (F-7). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminContentApiTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    DrawnVehicleService drawn;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    @Test
    void farmTransferListCountsOnlyPlantedPlots() {
        var fixtures = fx();
        Who admin = fixtures.admin();
        Who owner = fixtures.member();
        String nickname = jdbc.queryForObject("SELECT nickname FROM players WHERE id = ?", String.class, owner.playerId());
        jdbc.update("UPDATE players SET coin_balance = 1000 WHERE id = ?", owner.playerId());
        Res claim = fixtures.call(owner, "POST", "/api/v1/me/farm-lots", null, UUID.randomUUID().toString());
        assertThat(claim.status()).isEqualTo(201);
        String assetId = (String) ((Map<?, ?>) claim.body().get("farm")).get("farmId");
        String path = "/api/v1/admin/farm-lots?q=" + nickname;
        Res empty = fixtures.call(admin, "GET", path, null);
        assertThat(empty.status()).isEqualTo(200);
        assertThat(empty.list("farms")).hasSize(1);
        Map<?, ?> emptyFarm = (Map<?, ?>) empty.list("farms").getFirst();
        assertThat(emptyFarm.get("assetId")).isEqualTo(assetId);
        assertThat(emptyFarm.get("growingCount")).isEqualTo(0);

        jdbc.update("UPDATE farm_plots SET crop_code = 'LETTUCE', planted_at = now() WHERE property_asset_id = ? AND slot_index = 0",
                UUID.fromString(assetId));
        Res planted = fixtures.call(admin, "GET", path, null);
        assertThat(planted.status()).isEqualTo(200);
        assertThat(planted.list("farms")).hasSize(1);
        Map<?, ?> farm = (Map<?, ?>) planted.list("farms").getFirst();
        assertThat(farm.get("assetId")).isEqualTo(assetId);
        assertThat(farm.get("growingCount")).isEqualTo(1);
    }

    private UUID drawnVehicle(Who owner) {
        UUID op = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?, 'SEED', ?, ?, 'COMMITTED')",
                op, owner.playerId(), "seed-" + op, "0".repeat(64));
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO drawn_vehicles(id, owner_player_id, name, generator_version, mesh_json, look_json, model_code, business_operation_id) VALUES (?, ?, '이상한 차', 1, '{}', '{}', 'open-common', ?)",
                id, owner.playerId(), op);
        jdbc.update("INSERT INTO player_drawn_vehicle_selections (player_id, drawn_vehicle_id) VALUES (?, ?)", owner.playerId(), id);
        return id;
    }

    @Test
    @DisplayName("숨기면 다른 주민에게 안 보이고(섬 공유 · 몸통 API) 되돌리면 다시 보임 · 감사 두 줄 · 주인 메일")
    @SuppressWarnings("unchecked")
    void 숨기기() {
        Who admin = fx().admin();
        Who owner = fx().member();
        UUID id = drawnVehicle(owner);
        assertThat(drawn.shared(owner.playerId())).isPresent();
        assertThat(new ApiClient(port).send("GET", "/api/v1/drawn-vehicles/" + id + "/shared", null, owner.cookie()).status()).isEqualTo(200);

        Res list = fx().call(admin, "GET", "/api/v1/admin/drawn-vehicles?playerId=" + owner.playerId(), null);
        assertThat(list.status()).isEqualTo(200);
        assertThat((List<Map<String, Object>>) (List<?>) list.list("vehicles")).extracting(v -> v.get("id")).containsExactly(id.toString());

        assertThat(fx().call(admin, "POST", "/api/v1/admin/drawn-vehicles/" + id + "/hide", Map.of()).status()).as("사유 필수").isEqualTo(400);
        Res hide = fx().call(admin, "POST", "/api/v1/admin/drawn-vehicles/" + id + "/hide", Map.of("reason", "부적절한 그림"));
        assertThat(hide.status()).isEqualTo(200);
        assertThat(hide.body().get("changed")).isEqualTo(true);
        assertThat(drawn.shared(owner.playerId())).isEmpty();
        assertThat(new ApiClient(port).send("GET", "/api/v1/drawn-vehicles/" + id + "/shared", null, owner.cookie()).status()).isEqualTo(404);
        assertThat(fx().call(admin, "POST", "/api/v1/admin/drawn-vehicles/" + id + "/hide", Map.of("reason", "또 숨김")).body().get("changed"))
                .isEqualTo(false);
        Res hiddenOnly = fx().call(admin, "GET", "/api/v1/admin/drawn-vehicles?hidden=true&playerId=" + owner.playerId(), null);
        assertThat((List<?>) hiddenOnly.list("vehicles")).hasSize(1);

        assertThat(fx().call(admin, "POST", "/api/v1/admin/drawn-vehicles/" + id + "/unhide", Map.of("reason", "다시 봄")).status()).isEqualTo(200);
        assertThat(drawn.shared(owner.playerId())).isPresent();
        assertThat(jdbc.queryForList("SELECT action FROM admin_actions WHERE target_id = ? ORDER BY created_at", String.class, id.toString()))
                .containsExactly("DRAWN_VEHICLE_HIDE", "DRAWN_VEHICLE_UNHIDE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id = ? AND data->>'drawnVehicleId' = ?",
                Long.class, owner.playerId(), id.toString())).isEqualTo(2);
    }

    @Test
    @DisplayName("레이스 시즌 목록 · 트랙, 일반 회원은 숨기기 · 목록 403")
    void 시즌과_권한() {
        Who admin = fx().admin();
        Res seasons = fx().call(admin, "GET", "/api/v1/admin/race-seasons", null);
        assertThat(seasons.status()).isEqualTo(200);
        assertThat((List<?>) seasons.list("tracks")).isNotEmpty();
        Who member = fx().member();
        UUID id = drawnVehicle(member);
        assertThat(fx().call(member, "POST", "/api/v1/admin/drawn-vehicles/" + id + "/hide", Map.of("reason", "x")).status()).isEqualTo(403);
        assertThat(fx().call(member, "GET", "/api/v1/admin/drawn-vehicles", null).status()).isEqualTo(403);
        assertThat(fx().call(member, "GET", "/api/v1/admin/race-seasons", null).status()).isEqualTo(403);
    }
}
