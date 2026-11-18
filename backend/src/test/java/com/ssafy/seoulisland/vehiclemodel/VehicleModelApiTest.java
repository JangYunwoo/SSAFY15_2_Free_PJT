package com.ssafy.seoulisland.vehiclemodel;

import static com.ssafy.seoulisland.support.CustomizationFixtures.key;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;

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
 * 차종 · 등급 성능 상점 (V41): 실제 HTTP · 세션 · PostgreSQL.
 * 지킬 것: 가격 · physics · 소유는 서버가 정한다, 같은 키 재시도는 한 번만 차감, 남의 차 · 안 가진 모델은 못 쓴다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class VehicleModelApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired VehicleModelService service;

    private CustomizationFixtures fx;
    private ApiClient api;

    private CustomizationFixtures fx() {
        if (fx == null) { api = new ApiClient(port); fx = new CustomizationFixtures(api, jdbc); }
        return fx;
    }

    private void coins(Player p, long n) { jdbc.update("UPDATE players SET coin_balance = ? WHERE id = ?::uuid", n, p.id()); }
    private long balance(Player p) { return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?::uuid", Long.class, p.id()); }
    private long count(String sql, Object... args) { return jdbc.queryForObject(sql, Long.class, args); }
    private Res buy(Player p, String code, String k) { return fx().call(p, "POST", "/api/v1/me/vehicle-models/" + code + "/purchase", null, k); }

    @SuppressWarnings("unchecked")
    private Map<String, Object> model(Res catalog, String code) {
        return catalog.list("models").stream().map(m -> (Map<String, Object>) m).filter(m -> code.equals(m.get("modelCode"))).findFirst().orElseThrow();
    }

    @Test
    @DisplayName("손님은 기본 카트(무료 · 보유) + 슈퍼카 + 매장 라인업 200대를 본다. physics · 능력치는 서버 계산, 은퇴 모델은 안 보임")
    void 손님_목록() {
        fx();
        Res res = api.send("GET", "/api/v1/vehicle-models", null, null);
        assertThat(res.status()).isEqualTo(200);
        assertThat(res.list("models")).hasSize(202);
        assertThat(((Map<?, ?>) model(res, "super-italia").get("appearance")).get("realModel")).isEqualTo("italia");
        // 매장 라인업: 모델 코드 = 프런트 모양 열쇠(realModel) · 모두 고급 4800냥 (첫 차 값은 그대로)
        Map<String, Object> pickup = model(res, "us-pickup-ranch");
        assertThat(((Map<?, ?>) pickup.get("appearance")).get("realModel")).isEqualTo("us-pickup-ranch");
        assertThat(((Map<?, ?>) pickup.get("appearance")).get("category")).isEqualTo("foreign");
        assertThat(pickup.get("price")).isEqualTo(4800);
        assertThat(res.body().get("member")).isEqualTo(false);
        assertThat(res.body().get("dailyRoutineCoins")).isEqualTo(640);
        assertThat(count("SELECT count(*) FROM vehicle_models WHERE status IN ('ACTIVE', 'HIDDEN') AND grade_code = 'RARE'"))
                .isZero();
        assertThat(count("SELECT count(DISTINCT grade_code) FROM vehicle_models WHERE status IN ('ACTIVE', 'HIDDEN')"))
                .isEqualTo(3);
        Map<String, Object> starter = model(res, "open-common");
        assertThat(starter.get("price")).isEqualTo(0);
        assertThat(starter.get("owned")).isEqualTo(true);
        assertThat(starter.get("name")).isEqualTo("기본 카트");
        Map<String, Object> premium = model(res, "super-italia");
        assertThat(premium.get("price")).isEqualTo(4800);
        assertThat(premium.get("owned")).isEqualTo(false);
        assertThat(((Map<?, ?>) premium.get("physics")).get("boostSpeed")).isEqualTo(18.72);
        assertThat(((Map<?, ?>) premium.get("stats")).get("speed")).isEqualTo(118);
    }

    @Test
    @DisplayName("시드 모델(은퇴 포함)이 모두 튜닝 규칙(잠금 0 · 각 10 이하 · 예산 · 터보 25 이하)을 지킨다")
    void 시드_규칙() {
        fx();
        for (Map<String, Object> m : jdbc.queryForList("SELECT model_code, body_class, grade_code FROM vehicle_models")) {
            var model = service.find((String) m.get("model_code")).orElseThrow();
            assertThat(VehicleModelRules.validateTuning(model.tuning(), service.lockedStatOf(model.bodyClass()),
                    service.budgetOf(model.gradeCode()), model.basePhysics())).as(model.code()).isEmpty();
        }
        // OPEN 기본 physics = 기존 seoul-car v1 템플릿 (기본 차 주행감 유지)
        var open = service.find("open-common").orElseThrow().basePhysics();
        String v7 = jdbc.queryForObject("SELECT physics_config_json::text FROM vehicle_templates WHERE code = 'seoul-car' AND version = 1", String.class);
        for (String f : List.of("maxSpeed", "boostSpeed", "accel", "brake", "reverse", "steer", "offroad", "coast"))
            assertThat(v7).contains("\"" + f + "\": " + open.get(f).toString().replaceAll("\\.0$", ""));
    }

    @Test
    @DisplayName("구매: 잔액 차감 · 원장 1건 · 소유 1행, 같은 키 재시도는 같은 응답 · 차감 없음")
    void 구매_멱등() {
        Player me = fx().newPlayer();
        coins(me, 5400);
        String k = key();
        Res first = buy(me, "super-italia", k);
        assertThat(first.status()).as(first.body().toString()).isEqualTo(201);
        assertThat(first.body().get("pricePaid")).isEqualTo(4800);
        assertThat(first.body().get("coinBalance")).isEqualTo(600);
        Res again = buy(me, "super-italia", k);
        assertThat(again.status()).isEqualTo(201);
        assertThat(again.body()).isEqualTo(first.body());
        assertThat(balance(me)).isEqualTo(600);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id = ?::uuid AND reason_type = 'VEHICLE_MODEL_PURCHASE'", me.id())).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM player_vehicle_models WHERE player_id = ?::uuid", me.id())).isEqualTo(1);
        // 목록에 보유로 표시
        assertThat(model(fx().get(me, "/api/v1/vehicle-models"), "super-italia").get("owned")).isEqualTo(true);
        // 같은 키를 다른 모델에 쓰면 거절
        assertThat(buy(me, "kei-common", k).code()).isEqualTo("IDEMPOTENCY_KEY_REUSED");
    }

    @Test
    @DisplayName("숨김 보상 차량은 비회원에게 숨기고 보유 회원 차고에는 표시한다")
    void 숨김_보상_차량_차고_노출() {
        Player me = fx().newPlayer();
        coins(me, 5400);
        assertThat(buy(me, "super-italia", key()).status()).isEqualTo(201);
        jdbc.update("UPDATE vehicle_models SET status = 'HIDDEN' WHERE model_code = 'super-italia'");
        try {
            assertThat(api.send("GET", "/api/v1/vehicle-models", null, null).list("models"))
                    .noneMatch(m -> "super-italia".equals(((Map<?, ?>) m).get("modelCode")));
            Map<String, Object> reward = model(fx().get(me, "/api/v1/vehicle-models"), "super-italia");
            assertThat(reward.get("owned")).isEqualTo(true);
            String car = fx().baseVehicle(me);
            assertThat(fx().call(me, "PUT", "/api/v1/me/vehicles/" + car + "/model", Map.of("modelCode", "super-italia"), null).status())
                    .isEqualTo(200);
        } finally {
            jdbc.update("UPDATE vehicle_models SET status = 'ACTIVE' WHERE model_code = 'super-italia'");
        }
    }

    @Test
    @DisplayName("이미 가짐 409 · 기본 모델 409 · 잔액 부족 422 · 없는/숨긴/은퇴 모델 404 · 로그인 없음 401 · 키 없음 400 — 차감 없음")
    void 구매_거절() {
        Player me = fx().newPlayer();
        coins(me, 900);
        Res poor = buy(me, "super-italia", key());
        assertThat(poor.status()).isEqualTo(422);
        assertThat(poor.code()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(buy(me, "open-common", key()).code()).isEqualTo("VEHICLE_MODEL_STARTER");
        assertThat(buy(me, "rocket-elite", key()).status()).isEqualTo(404);
        assertThat(buy(me, "suv-common", key()).status()).as("retired").isEqualTo(404);
        coins(me, 5400);
        jdbc.update("UPDATE vehicle_models SET status = 'HIDDEN' WHERE model_code = 'super-italia'");
        try {
            assertThat(buy(me, "super-italia", key()).status()).isEqualTo(404);
        } finally {
            jdbc.update("UPDATE vehicle_models SET status = 'ACTIVE' WHERE model_code = 'super-italia'");
        }
        assertThat(balance(me)).isEqualTo(5400);
        assertThat(buy(me, "super-italia", key()).status()).isEqualTo(201);
        Res owned = buy(me, "super-italia", key());
        assertThat(owned.status()).isEqualTo(409);
        assertThat(owned.code()).isEqualTo("VEHICLE_MODEL_OWNED");
        assertThat(balance(me)).isEqualTo(600);
        assertThat(api.sendWithHeaders("POST", "/api/v1/me/vehicle-models/super-italia/purchase", null, Map.of("Idempotency-Key", key())).status()).isEqualTo(401);
        assertThat(fx().call(me, "POST", "/api/v1/me/vehicle-models/super-italia/purchase", null, null).status()).isEqualTo(400);
    }

    @Test
    @DisplayName("내 차에 모델 적용: 안 가진 모델 403 · 남의 차 404 · 적용하면 활성 차 physics 가 그 모델 값, 주인이 바뀌면 기본 값")
    @SuppressWarnings("unchecked")
    void 차에_모델_적용() {
        Player me = fx().newPlayer(), other = fx().newPlayer();
        String car = fx().baseVehicle(me);
        String path = "/api/v1/me/vehicles/" + car + "/model";
        Res notOwned = fx().call(me, "PUT", path, Map.of("modelCode", "super-italia"), null);
        assertThat(notOwned.status()).isEqualTo(403);
        assertThat(notOwned.code()).isEqualTo("VEHICLE_MODEL_NOT_OWNED");
        coins(me, 19200);
        assertThat(buy(me, "super-italia", key()).status()).isEqualTo(201);
        assertThat(fx().call(other, "PUT", path, Map.of("modelCode", "open-common"), null).status()).isEqualTo(404);
        Res applied = fx().call(me, "PUT", path, Map.of("modelCode", "super-italia"), null);
        assertThat(applied.status()).as(applied.body().toString()).isEqualTo(200);

        String world = (String) ((Map<String, Object>) fx().get(me, "/api/v1/worlds").list("items").get(0)).get("id");
        assertThat(fx().call(me, "PUT", "/api/v1/me/worlds/" + world + "/active-vehicle", Map.of("vehicleAssetId", car), null).status()).isEqualTo(200);
        Map<String, Object> tpl = fx().get(me, "/api/v1/me/worlds/" + world + "/active-vehicle").child("vehicleTemplate");
        assertThat(((Map<String, Object>) tpl.get("physics")).get("maxSpeed"))
                .isEqualTo(service.physicsOf(service.find("super-italia").orElseThrow()).get("maxSpeed"));
        assertThat(((Map<String, Object>) tpl.get("model")).get("modelCode")).isEqualTo("super-italia");

        // 거래 등으로 주인이 바뀌었는데 새 주인이 모델을 안 가졌으면 기본(템플릿) 성능
        assertThat(service.effectiveModel(java.util.UUID.fromString(car), java.util.UUID.fromString(other.id()))).isEmpty();
        // 기본 모델로 되돌리기
        assertThat(fx().call(me, "PUT", path, Map.of("modelCode", "open-common"), null).status()).isEqualTo(200);
        assertThat(count("SELECT count(*) FROM vehicle_instances WHERE owned_asset_id = ?::uuid AND model_code IS NULL", car)).isEqualTo(1);
    }

    @Test
    @DisplayName("등급별 5대: 최상급 탈것이 5대면 다른 차에 최상급 모델을 적용 409 (등급 그대로), 일반 5대면 기본 차 받기 409")
    void 등급별_한도() {
        Player me = fx().newPlayer();
        String car = fx().baseVehicle(me);
        coins(me, 19200);
        assertThat(buy(me, "super-italia", key()).status()).isEqualTo(201);
        for (int i = 0; i < 5; i++) seedDrawn(me, "super-italia");
        Res full = fx().call(me, "PUT", "/api/v1/me/vehicles/" + car + "/model", Map.of("modelCode", "super-italia"), null);
        assertThat(full.status()).as(full.body().toString()).isEqualTo(409);
        assertThat(full.code()).isEqualTo("VEHICLE_GRADE_LIMIT");
        assertThat(full.details()).containsEntry("grade", "PREMIUM").containsEntry("limit", 5);
        assertThat(count("SELECT count(*) FROM vehicle_instances WHERE owned_asset_id = ?::uuid AND model_code IS NULL", car)).isEqualTo(1);
        // 일반으로 되돌리기는 일반 칸이 있으면 된다 (자기 자신은 빼고 센다)
        assertThat(fx().call(me, "PUT", "/api/v1/me/vehicles/" + car + "/model", Map.of("modelCode", "open-common"), null).status()).isEqualTo(200);

        Player other = fx().newPlayer();
        for (int i = 0; i < 5; i++) seedDrawn(other, "open-common");
        Res base = fx().call(other, "POST", "/api/v1/me/base-vehicle", null, key());
        assertThat(base.status()).as(base.body().toString()).isEqualTo(409);
        assertThat(base.code()).isEqualTo("VEHICLE_GRADE_LIMIT");
        assertThat(count("SELECT count(*) FROM owned_assets WHERE owner_player_id = ?::uuid", other.id())).isZero();
    }

    private void seedDrawn(Player p, String model) {
        java.util.UUID op = java.util.UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?::uuid, 'SEED', ?, ?, 'COMMITTED')",
                op, p.id(), "seed-" + op, "0".repeat(64));
        jdbc.update("INSERT INTO drawn_vehicles(id, owner_player_id, name, generator_version, mesh_json, look_json, model_code, business_operation_id) VALUES (?, ?::uuid, 'seed', 1, '{}', '{}', ?, ?)",
                java.util.UUID.randomUUID(), p.id(), model, op);
    }

    @Test
    @DisplayName("마이그레이션: 기본 모델 1행 · 같은 (차종, 등급) 새 모델 허용 · 원장 사유 허용 · 기존 차 model_code 는 NULL")
    void 제약() {
        fx();
        assertThat(count("SELECT count(*) FROM vehicle_models WHERE starter")).isEqualTo(1);
        jdbc.update("INSERT INTO vehicle_models(model_code, body_class, grade_code, display_name, tuning_config, sort_order) VALUES ('sedan-premium-touring','SEDAN','PREMIUM','세단 고급 투어링','{\"speed\":2,\"accel\":4}',99)");
        try {
            assertThatThrownBy(() -> jdbc.update("INSERT INTO vehicle_models(model_code, body_class, grade_code, display_name, starter, sort_order) VALUES ('kei-free','KEI','COMMON','공짜',TRUE,98)"))
                    .hasMessageContaining("uq_vehicle_model_starter");
        } finally {
            jdbc.update("DELETE FROM vehicle_models WHERE model_code = 'sedan-premium-touring'");
        }
        assertThatThrownBy(() -> jdbc.update("INSERT INTO vehicle_grades(code, display_name, price, bonus_budget, appearance_tier, color, sort_order) VALUES ('MYTHIC','신화',1,'[]',5,'#ffffff',5)"))
                .hasMessageContaining("ck_vehicle_grade");
        Player me = fx().newPlayer();
        String car = fx().baseVehicle(me);
        assertThat(count("SELECT count(*) FROM vehicle_instances WHERE owned_asset_id = ?::uuid AND model_code IS NULL", car)).isEqualTo(1);
    }
}
