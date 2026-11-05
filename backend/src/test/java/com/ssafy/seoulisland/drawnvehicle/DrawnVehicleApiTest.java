package com.ssafy.seoulisland.drawnvehicle;

import static com.ssafy.seoulisland.support.CustomizationFixtures.key;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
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

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.CustomizationFixtures;
import com.ssafy.seoulisland.support.CustomizationFixtures.Player;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 그린 탈것 저장 (V42): 실제 HTTP · 세션 · PostgreSQL · S3Mock 업로드.
 * 지킬 것: 남의 것 404, 같은 키는 한 번만 저장, 원본 그림 보관/정리, 가진 성능 모델만, 늦은 저장이 새 편집을 덮지 않음.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class DrawnVehicleApiTest {
    static final JsonMapper JSON = JsonMapper.builder().build();
    static final String PATH = "/api/v1/me/drawn-vehicles";

    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;

    private CustomizationFixtures fx;
    private ApiClient api;

    private CustomizationFixtures fx() {
        if (fx == null) { api = new ApiClient(port); fx = new CustomizationFixtures(api, jdbc); }
        return fx;
    }

    private String drawing(Player p) { return fx().upload(p, CustomizationFixtures.png(256, 160, false), "image/png"); }

    static Map<String, Object> asMap(Object node) {
        return JSON.readValue(JSON.writeValueAsString(node), new TypeReference<Map<String, Object>>() {});
    }

    private static Map<String, Object> body(String sourceFileId, String modelCode) {
        Map<String, Object> b = new HashMap<>();
        b.put("name", "피카츄 탈것");
        b.put("sourceFileId", sourceFileId);
        b.put("mesh", asMap(DrawnVehicleRulesTest.mesh()));
        Map<String, Object> look = asMap(DrawnVehicleRulesTest.look());
        @SuppressWarnings("unchecked") var s = (Map<String, Object>) ((List<Object>) look.get("stickers")).get(0);
        s.put("stockId", "star-01");
        b.put("look", look);
        b.put("modelCode", modelCode);
        return b;
    }

    /** 저장 비용(200냥)만큼 먼저 채워 두고 저장 — 비용 자체는 {@link #저장_비용} 이 따로 본다 */
    private Res create(Player p, Map<String, Object> body, String k) {
        jdbc.update("UPDATE players SET coin_balance = coin_balance + ? WHERE id = ?::uuid", DrawnVehicleRules.SAVE_COST, p.id());
        return fx().call(p, "POST", PATH, body, k);
    }
    private long balance(Player p) { return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?::uuid", Long.class, p.id()); }
    private void seed(Player p, String model) {
        UUID op = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?::uuid, 'SEED', ?, ?, 'COMMITTED')",
                op, p.id(), "seed-" + op, "0".repeat(64));
        jdbc.update("INSERT INTO drawn_vehicles(id, owner_player_id, name, generator_version, mesh_json, look_json, model_code, business_operation_id) VALUES (?, ?::uuid, 'seed', 1, '{}', '{}', ?, ?)",
                UUID.randomUUID(), p.id(), model, op);
    }
    private long count(String sql, Object... args) { return jdbc.queryForObject(sql, Long.class, args); }

    private Res marketWrite(Player player, String path, Object body, String version) {
        var csrf = fx().get(player, "/api/v1/auth/csrf").body();
        Map<String,String> headers = new HashMap<>();
        headers.put("Cookie", player.session());
        headers.put((String) csrf.get("headerName"), (String) csrf.get("token"));
        headers.put("X-Player-ID", player.id());
        headers.put("Idempotency-Key", key());
        if (version != null) headers.put("If-Match", version);
        return api.sendWithHeaders("POST", path, body, headers);
    }

    @Test
    void 일반_3D_차량_판매_구매_차고_반영과_재판매_차단() {
        Player seller = fx().newPlayer(), buyer = fx().newPlayer();
        Res made = create(seller, body(drawing(seller), "open-common"), key());
        assertThat(made.status()).isEqualTo(201);
        String id = (String) made.body().get("id");
        String mine = "/api/v1/me/market/vehicles", market = "/api/v1/market/vehicle-listings";
        var request = Map.of("vehicleAssetId", id, "price", 100);
        assertThat(fx().get(seller, mine).list("items")).anySatisfy(item -> {
            assertThat(((Map<?, ?>) item).get("vehicleAssetId")).isEqualTo(id);
            assertThat(((Map<?, ?>) item).get("sellable")).isEqualTo(true);
        });
        assertThat(fx().call(seller, "PUT", PATH + "/" + id + "/active", null, null).status()).isEqualTo(200);
        Res listing = marketWrite(seller, market, request, null);
        assertThat(listing.status()).as(listing.body().toString()).isEqualTo(201);
        String detailPath = market + "/" + listing.body().get("id");
        assertThat(fx().get(buyer, market).list("items")).anySatisfy(item -> assertThat(((Map<?, ?>) item).get("vehicleAssetId")).isEqualTo(id));
        assertThat(fx().get(buyer, detailPath).child("drawnPreview")).containsKeys("mesh", "look");
        assertThat(fx().call(seller, "PUT", PATH + "/" + id, Map.of("revision", 1, "name", "수정"), null).code()).isEqualTo("ALREADY_LISTED");
        jdbc.update("UPDATE players SET coin_balance = 1000 WHERE id = ?::uuid", buyer.id());
        Res bought = marketWrite(buyer, detailPath + "/purchase", null, "\"1\"");
        assertThat(bought.status()).as(bought.body().toString()).isEqualTo(201);
        assertThat(fx().get(seller, PATH + "/active").status()).isEqualTo(204);
        assertThat(fx().get(seller, PATH + "/" + id).status()).isEqualTo(404);
        assertThat(fx().get(buyer, PATH).list("items")).anySatisfy(item -> assertThat(((Map<?, ?>) item).get("id")).isEqualTo(id));
        assertThat(fx().call(buyer, "PUT", PATH + "/" + id + "/active", null, null).status()).isEqualTo(200);
        assertThat(fx().get(buyer, mine).list("items")).isEmpty();
        assertThat(marketWrite(buyer, market, request, null).details().get("reason")).isEqualTo("NOT_CREATOR");
    }

    @Test
    void 숨김_차량은_올릴_수_없고_판매_중_삭제하면_매물을_닫는다() {
        Player seller = fx().newPlayer(), buyer = fx().newPlayer();
        Res made = create(seller, body(drawing(seller), "open-common"), key());
        assertThat(made.status()).isEqualTo(201);
        String id = (String) made.body().get("id"), market = "/api/v1/market/vehicle-listings";
        var request = Map.of("vehicleAssetId", id, "price", 100);
        jdbc.update("UPDATE drawn_vehicles SET hidden_at=now() WHERE id=?::uuid", id);
        assertThat(fx().get(seller, "/api/v1/me/market/vehicles").list("items")).isEmpty();
        assertThat(marketWrite(seller, market, request, null).status()).isEqualTo(404);
        jdbc.update("UPDATE drawn_vehicles SET hidden_at=NULL WHERE id=?::uuid", id);
        Res listing = marketWrite(seller, market, request, null);
        assertThat(listing.status()).isEqualTo(201);
        String detailPath = market + "/" + listing.body().get("id");
        assertThat(fx().call(seller, "DELETE", PATH + "/" + id, null, null).status()).isEqualTo(204);
        assertThat(fx().get(seller, detailPath).body().get("status")).isEqualTo("CANCELLED");
        assertThat(fx().get(buyer, detailPath).status()).isEqualTo(404);
    }

    @Test
    @DisplayName("저장 → 목록 · 불러오기(메시 · 꾸미기 · 성능 · 원본 그림 주소), 원본 그림은 보관 기한이 풀린다")
    void 저장과_불러오기() {
        Player me = fx().newPlayer();
        String file = drawing(me);
        Res made = create(me, body(file, "open-common"), key());
        assertThat(made.status()).as(made.body().toString()).isEqualTo(201);
        String id = (String) made.body().get("id");
        assertThat(made.body().get("revision")).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM uploaded_files WHERE id = ?::uuid AND expires_at IS NULL", file)).isEqualTo(1);

        Res list = fx().get(me, PATH);
        assertThat(list.list("items")).hasSize(1);
        Res one = fx().get(me, PATH + "/" + id);
        assertThat(one.status()).isEqualTo(200);
        assertThat(one.child("mesh").get("aspect")).isEqualTo(2.0);
        assertThat(one.child("look").get("finish")).isEqualTo("glossy");
        assertThat((String) one.body().get("sourceUrl")).isNotBlank();
        assertThat(((Number) ((Map<?, ?>) one.child("model").get("physics")).get("maxSpeed")).doubleValue()).isEqualTo(11.0);
        // 내 차 목록에서 그림을 함께 보여 줄 원본 주소 · 등급 · 등급별 보유 대수
        @SuppressWarnings("unchecked") Map<String, Object> item = (Map<String, Object>) list.list("items").get(0);
        assertThat((String) item.get("sourceUrl")).isNotBlank();
        assertThat(item.get("grade")).isEqualTo("COMMON");
        assertThat(list.child("gradeCounts").get("COMMON")).isEqualTo(1);
        assertThat(list.body().get("perGrade")).isEqualTo(5);
        // 그린 탈것만 따로 세던 20대 한도는 없다 (1101 #18) — 한도는 등급별 5대 하나
        assertThat(list.body()).doesNotContainKey("limit");
        assertThat(list.body().get("saveCost")).isEqualTo(200);
    }

    @Test
    @DisplayName("저장 비용: 200냥 차감 · 원장 1건 (같은 키 재시도는 차감 없음), 모자라면 422 · 저장 안 됨, 지워도 환불 없음")
    void 저장_비용() {
        Player me = fx().newPlayer();
        jdbc.update("UPDATE players SET coin_balance = 250 WHERE id = ?::uuid", me.id());
        String k = key();
        Res made = fx().call(me, "POST", PATH, body(drawing(me), "open-common"), k);
        assertThat(made.status()).as(made.body().toString()).isEqualTo(201);
        assertThat(made.body().get("pricePaid")).isEqualTo(200);
        assertThat(made.body().get("coinBalance")).isEqualTo(50);
        assertThat(fx().call(me, "POST", PATH, body(drawing(me), "open-common"), k).status()).isIn(201, 409);
        assertThat(balance(me)).isEqualTo(50);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id = ?::uuid AND reason_type = 'DRAWN_VEHICLE_SAVE' AND amount = -200", me.id())).isEqualTo(1);

        Res poor = fx().call(me, "POST", PATH, body(drawing(me), "open-common"), key());
        assertThat(poor.status()).isEqualTo(422);
        assertThat(poor.code()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(count("SELECT count(*) FROM drawn_vehicles WHERE owner_player_id = ?::uuid", me.id())).isEqualTo(1);

        assertThat(fx().call(me, "DELETE", PATH + "/" + made.body().get("id"), null, null).status()).isEqualTo(204);
        assertThat(balance(me)).isEqualTo(50);
    }

    @Test
    @DisplayName("같은 Idempotency-Key 재전송은 같은 탈것 1대, 같은 키 다른 본문은 409, 같은 그림 두 번 저장은 409")
    void 중복_요청() {
        Player me = fx().newPlayer();
        String file = drawing(me), k = key();
        Res a = create(me, body(file, "open-common"), k), b = create(me, body(file, "open-common"), k);
        assertThat(a.status()).isEqualTo(201);
        assertThat(b.status()).isEqualTo(201);
        assertThat(b.body().get("id")).isEqualTo(a.body().get("id"));
        assertThat(count("SELECT count(*) FROM drawn_vehicles WHERE owner_player_id = ?::uuid", me.id())).isEqualTo(1);
        var changed = body(file, "open-common"); changed.put("name", "다른 이름");
        assertThat(create(me, changed, k).code()).isEqualTo("IDEMPOTENCY_KEY_REUSED");
        Res again = create(me, body(file, "open-common"), key());
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.code()).isEqualTo("DRAWN_VEHICLE_SOURCE_USED");
        assertThat(count("SELECT count(*) FROM drawn_vehicles WHERE owner_player_id = ?::uuid", me.id())).isEqualTo(1);
    }

    @Test
    @DisplayName("서버 검증: 깨진 메시 · 허용 목록 밖 스티커 400, 안 가진 성능 403, 남의 원본 그림 404, 키 없음 400, 로그인 없음 401 — 아무것도 저장 안 됨")
    void 검증() {
        Player me = fx().newPlayer(), other = fx().newPlayer();
        String file = drawing(me);
        var bad = body(file, "open-common");
        @SuppressWarnings("unchecked") var paint = (Map<String, Object>) ((Map<String, Object>) bad.get("mesh")).get("paint");
        paint.put("labels", List.of(0, 999));
        Res r = create(me, bad, key());
        assertThat(r.status()).isEqualTo(400);
        assertThat(r.code()).isEqualTo("INVALID_DRAWN_VEHICLE");
        var evil = body(file, "open-common");
        @SuppressWarnings("unchecked") var st = (Map<String, Object>) ((List<Object>) ((Map<String, Object>) evil.get("look")).get("stickers")).get(0);
        st.put("stockId", "https://evil.example/x.png");
        assertThat(create(me, evil, key()).status()).isEqualTo(400);
        Res notOwned = create(me, body(file, "sports-elite"), key());
        assertThat(notOwned.status()).isEqualTo(403);
        assertThat(notOwned.code()).isEqualTo("VEHICLE_MODEL_NOT_OWNED");
        UUID rewardOperation = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?::uuid, 'SEED', ?, ?, 'COMMITTED')",
                rewardOperation, me.id(), "seed-f1-" + rewardOperation, "0".repeat(64));
        jdbc.update("INSERT INTO player_vehicle_models(player_id, model_code, price_paid, business_operation_id) VALUES (?::uuid, 'racing-f1', 0, ?)",
                me.id(), rewardOperation);
        Res rewardModel = create(me, body(file, "racing-f1"), key());
        assertThat(rewardModel.status()).isEqualTo(422);
        assertThat(rewardModel.code()).isEqualTo("REWARD_VEHICLE_NOT_CUSTOMIZATION");
        Res stolen = create(other, body(file, "open-common"), key());
        assertThat(stolen.status()).isEqualTo(404);
        assertThat(stolen.code()).isEqualTo("SOURCE_FILE_NOT_FOUND");
        assertThat(fx().call(me, "POST", PATH, body(file, "open-common"), null).status()).isEqualTo(400);
        assertThat(api.sendWithHeaders("POST", PATH, body(file, "open-common"), Map.of("Idempotency-Key", key())).status()).isEqualTo(401);
        assertThat(count("SELECT count(*) FROM drawn_vehicles WHERE owner_player_id IN (?::uuid, ?::uuid)", me.id(), other.id())).isZero();
    }

    @Test
    @DisplayName("소유권: 남의 탈것은 읽기 · 고치기 · 고르기 · 지우기 모두 404")
    void 소유권() {
        Player me = fx().newPlayer(), other = fx().newPlayer();
        String id = (String) create(me, body(drawing(me), "open-common"), key()).body().get("id");
        assertThat(fx().get(other, PATH + "/" + id).status()).isEqualTo(404);
        assertThat(fx().call(other, "PUT", PATH + "/" + id, Map.of("name", "내 것", "revision", 1), null).status()).isEqualTo(404);
        assertThat(fx().call(other, "PUT", PATH + "/" + id + "/active", null, null).status()).isEqualTo(404);
        assertThat(fx().call(other, "DELETE", PATH + "/" + id, null, null).status()).isEqualTo(404);
        assertThat(fx().get(other, PATH).list("items")).isEmpty();
        assertThat(fx().get(me, PATH + "/" + id).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("고치기: 맞는 revision 이면 꾸미기 · 성능 · 이름이 바뀌고 revision 이 오른다, 낡은 revision 은 409")
    @SuppressWarnings("unchecked")
    void 고치기와_충돌() {
        Player me = fx().newPlayer();
        jdbc.update("UPDATE players SET coin_balance = 19200 WHERE id = ?::uuid", me.id());
        assertThat(fx().call(me, "POST", "/api/v1/me/vehicle-models/super-italia/purchase", null, key()).status()).isEqualTo(201);
        String id = (String) create(me, body(drawing(me), "open-common"), key()).body().get("id");
        Map<String, Object> look = asMap(DrawnVehicleRulesTest.look());
        ((Map<String, Object>) look.get("regions")).put("0", "#123456");
        ((List<Object>) look.get("stickers")).clear();
        Res ok = fx().call(me, "PUT", PATH + "/" + id, Map.of("look", look, "modelCode", "super-italia", "name", "번개 피카츄", "revision", 1), null);
        assertThat(ok.status()).as(ok.body().toString()).isEqualTo(200);
        assertThat(ok.body().get("revision")).isEqualTo(2);
        assertThat(ok.body().get("name")).isEqualTo("번개 피카츄");
        assertThat(((Number) ((Map<?, ?>) ok.child("model").get("physics")).get("maxSpeed")).doubleValue()).isGreaterThan(12.5); // 슈퍼카 = SPORTS 12.5 + 튜닝
        assertThat(((Map<?, ?>) ok.child("look").get("regions")).get("0")).isEqualTo("#123456");
        Res stale = fx().call(me, "PUT", PATH + "/" + id, Map.of("name", "옛날 창", "revision", 1), null);
        assertThat(stale.status()).isEqualTo(409);
        assertThat(stale.code()).isEqualTo("DRAWN_VEHICLE_CONFLICT");
        assertThat(stale.details().get("revision")).isEqualTo(2);
        assertThat(fx().call(me, "PUT", PATH + "/" + id, Map.of("modelCode", "sports-elite", "revision", 2), null).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("소환 선택 · 해제, 지우면 404 · 목록에서 빠지고 선택도 풀리며 원본 그림은 정리 대상이 된다")
    void 선택과_지우기() {
        Player me = fx().newPlayer();
        String file = drawing(me);
        String id = (String) create(me, body(file, "open-common"), key()).body().get("id");
        assertThat(fx().get(me, PATH + "/active").status()).isEqualTo(204);
        assertThat(fx().call(me, "PUT", PATH + "/" + id + "/active", null, null).status()).isEqualTo(200);
        Res active = fx().get(me, PATH + "/active");
        assertThat(active.body().get("id")).isEqualTo(id);
        assertThat(active.body().get("active")).isEqualTo(true);
        assertThat(fx().call(me, "DELETE", PATH + "/active", null, null).status()).isEqualTo(204);
        assertThat(fx().get(me, PATH + "/active").status()).isEqualTo(204);

        assertThat(fx().call(me, "PUT", PATH + "/" + id + "/active", null, null).status()).isEqualTo(200);
        assertThat(fx().call(me, "DELETE", PATH + "/" + id, null, null).status()).isEqualTo(204);
        assertThat(fx().get(me, PATH + "/" + id).status()).isEqualTo(404);
        assertThat(fx().get(me, PATH).list("items")).isEmpty();
        assertThat(fx().get(me, PATH + "/active").status()).isEqualTo(204);
        assertThat(count("SELECT count(*) FROM uploaded_files WHERE id = ?::uuid AND expires_at IS NOT NULL", file)).isEqualTo(1);
        assertThat(fx().call(me, "DELETE", PATH + "/" + id, null, null).status()).isEqualTo(404);
    }

    @Test
    @DisplayName("다른 주민 화면용 몸통: 주인이 소환 중일 때만 손님에게도 메시 · 꾸미기만 (이름 · 원본 그림 없음), 해제 · 지우면 404")
    void 공유_몸통() {
        Player me = fx().newPlayer();
        String id = (String) create(me, body(drawing(me), "open-common"), key()).body().get("id");
        String shared = "/api/v1/drawn-vehicles/" + id + "/shared";
        assertThat(api.send("GET", shared, null, null).status()).isEqualTo(404);

        assertThat(fx().call(me, "PUT", PATH + "/" + id + "/active", null, null).status()).isEqualTo(200);
        Res guest = api.send("GET", shared, null, null);
        assertThat(guest.status()).as(guest.body().toString()).isEqualTo(200);
        assertThat(guest.body()).containsOnlyKeys("id", "revision", "mesh", "look");
        assertThat(guest.body().get("id")).isEqualTo(id);

        assertThat(fx().call(me, "DELETE", PATH + "/active", null, null).status()).isEqualTo(204);
        assertThat(api.send("GET", shared, null, null).status()).isEqualTo(404);
        assertThat(fx().call(me, "PUT", PATH + "/" + id + "/active", null, null).status()).isEqualTo(200);
        assertThat(fx().call(me, "DELETE", PATH + "/" + id, null, null).status()).isEqualTo(204);
        assertThat(api.send("GET", shared, null, null).status()).isEqualTo(404);
        assertThat(api.send("GET", "/api/v1/drawn-vehicles/" + UUID.randomUUID() + "/shared", null, null).status()).isEqualTo(404);
    }

    @Test
    @DisplayName("등급별 5대: 일반 탈것이 5대면 일반 저장 409 · 차감 없음, 가진 최상급 모델로는 저장된다, 고치기로 등급을 올려도 409")
    void 등급별_한도() {
        Player me = fx().newPlayer();
        for (int i = 0; i < 5; i++) seed(me, "open-common");
        long before = balance(me);
        Res full = fx().call(me, "POST", PATH, body(drawing(me), "open-common"), key());
        assertThat(full.status()).as(full.body().toString()).isEqualTo(409);
        assertThat(full.code()).isEqualTo("VEHICLE_GRADE_LIMIT");
        assertThat(full.details()).containsEntry("grade", "COMMON").containsEntry("limit", 5);
        assertThat(balance(me)).isEqualTo(before);
        // 안 가진 모델이 적힌 탈것은 일반으로 센다 → 여전히 가득
        jdbc.update("UPDATE players SET coin_balance = 19200 WHERE id = ?::uuid", me.id());
        assertThat(fx().call(me, "POST", "/api/v1/me/vehicle-models/super-italia/purchase", null, key()).status()).isEqualTo(201);
        Res elite = create(me, body(drawing(me), "super-italia"), key());
        assertThat(elite.status()).as(elite.body().toString()).isEqualTo(201);
        assertThat(fx().get(me, PATH).child("gradeCounts")).containsEntry("COMMON", 5).containsEntry("PREMIUM", 1);

        for (int i = 0; i < 4; i++) seed(me, "super-italia");
        String common = (String) fx().get(me, PATH).list("items").stream().map(o -> (Map<?, ?>) o)
                .filter(m -> "COMMON".equals(m.get("grade"))).findFirst().orElseThrow().get("id");
        Res up = fx().call(me, "PUT", PATH + "/" + common, Map.of("modelCode", "super-italia", "revision", 1), null);
        assertThat(up.status()).isEqualTo(409);
        assertThat(up.code()).isEqualTo("VEHICLE_GRADE_LIMIT");
    }

    @Test
    @DisplayName("앞 + 옆 두 장: 옆모습 원본 그림도 보관 · 주소를 주고, 지우면 둘 다 정리 대상. 한 장 탈것 · 같은 그림은 거절")
    void 앞_옆_원본() {
        Player me = fx().newPlayer();
        String front = drawing(me), side = drawing(me);
        Map<String, Object> b = body(front, "open-common");
        tools.jackson.databind.node.ObjectNode mesh = DrawnVehicleRulesTest.meshV2("inflate");
        mesh.put("view", "both");
        tools.jackson.databind.node.ObjectNode sideShape = JSON.createObjectNode();
        sideShape.put("aspect", 1.8);
        sideShape.set("parts", DrawnVehicleRulesTest.mesh().get("parts").deepCopy());
        sideShape.set("paint", DrawnVehicleRulesTest.mesh().get("paint").deepCopy());
        mesh.set("side", sideShape);
        b.put("mesh", asMap(mesh));

        Map<String, Object> same = new HashMap<>(b);
        same.put("sideSourceFileId", front);
        assertThat(create(me, same, key()).status()).isEqualTo(400);
        Map<String, Object> lone = body(drawing(me), "open-common");
        lone.put("sideSourceFileId", side);
        assertThat(create(me, lone, key()).status()).isEqualTo(400);

        b.put("sideSourceFileId", side);
        Res made = create(me, b, key());
        assertThat(made.status()).as(made.body().toString()).isEqualTo(201);
        String id = (String) made.body().get("id");
        assertThat(count("SELECT count(*) FROM uploaded_files WHERE id = ?::uuid AND expires_at IS NULL", side)).isEqualTo(1);
        assertThat((String) fx().get(me, PATH + "/" + id).body().get("sideSourceUrl")).isNotBlank();

        assertThat(fx().call(me, "DELETE", PATH + "/" + id, null, null).status()).isEqualTo(204);
        assertThat(count("SELECT count(*) FROM uploaded_files WHERE id IN (?::uuid, ?::uuid) AND expires_at IS NOT NULL", front, side)).isEqualTo(2);
    }

    @Test
    @DisplayName("2단계 첫 자동차: 한 면 저장은 거절하고 정면·측면 저장 성공 때 일반전 단계와 길안내를 연다")
    void 스토리_첫_자동차는_두_면이_필수() {
        Player me = fx().newPlayer();
        jdbc.update("""
                UPDATE main_story_progress
                SET story_version=1, enrollment_type='NEW_ACCOUNT', status='ACTIVE',
                    current_chapter=2, max_reached_chapter=2, current_step='CREATE_STARTER_VEHICLE'
                WHERE player_id=?::uuid
                """, me.id());
        // 2단계 순서: 면허 → 첫 자동차 (면허 기록이 없으면 진행 보정이 면허 단계로 되돌린다)
        jdbc.update("""
                INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,evidence_json)
                VALUES (?::uuid,1,2,'GET_DRIVING_LICENSE','{}'::jsonb)
                """, me.id());

        Res oneView = create(me, body(drawing(me), "open-common"), key());
        assertThat(oneView.status()).isEqualTo(400);
        assertThat(oneView.code()).isEqualTo("STORY_TWO_VIEW_REQUIRED");
        assertThat(count("SELECT count(*) FROM drawn_vehicles WHERE owner_player_id=?::uuid", me.id())).isZero();

        String front = drawing(me), side = drawing(me);
        Map<String, Object> twoView = body(front, "open-common");
        tools.jackson.databind.node.ObjectNode mesh = DrawnVehicleRulesTest.meshV2("inflate");
        mesh.put("view", "both");
        tools.jackson.databind.node.ObjectNode sideShape = JSON.createObjectNode();
        sideShape.put("aspect", 1.8);
        sideShape.set("parts", DrawnVehicleRulesTest.mesh().get("parts").deepCopy());
        sideShape.set("paint", DrawnVehicleRulesTest.mesh().get("paint").deepCopy());
        mesh.set("side", sideShape);
        twoView.put("mesh", asMap(mesh));
        twoView.put("sideSourceFileId", side);

        Res made = create(me, twoView, key());
        assertThat(made.status()).as(made.body().toString()).isEqualTo(201);
        assertThat(jdbc.queryForMap("SELECT current_chapter,current_step FROM main_story_progress WHERE player_id=?::uuid", me.id()))
                .containsEntry("current_chapter", 2).containsEntry("current_step", "COMPLETE_FIRST_RACE");
        assertThat(count("SELECT count(*) FROM main_story_step_completions WHERE player_id=?::uuid AND step_code='CREATE_STARTER_VEHICLE'", me.id())).isEqualTo(1);
    }

    @Test
    @DisplayName("위조 · 동시 (13번 9-4): 본문 price · coinBalance 는 무시, 잔액 한 번 값일 때 동시 저장 2건 → 1건 201 · 1건 422, 잔액 0 · 원장 1행")
    void 위조_금액과_동시_저장() throws Exception {
        Player me = fx().newPlayer();
        jdbc.update("UPDATE players SET coin_balance = ? WHERE id = ?::uuid", DrawnVehicleRules.SAVE_COST, me.id());
        Map<String, Object> forged = body(drawing(me), "open-common");
        forged.put("price", 1);
        forged.put("coinBalance", 999_999);
        String other = drawing(me);
        var pool = java.util.concurrent.Executors.newFixedThreadPool(2);
        try {
            var start = new java.util.concurrent.CountDownLatch(1);
            var a = pool.submit(() -> { start.await(); return fx().call(me, "POST", PATH, forged, key()); });
            var b = pool.submit(() -> { start.await(); return fx().call(me, "POST", PATH, body(other, "open-common"), key()); });
            start.countDown();
            List<Res> results = List.of(a.get(), b.get());
            assertThat(results).extracting(Res::status).containsExactlyInAnyOrder(201, 422);
            Res ok = results.stream().filter(r -> r.status() == 201).findFirst().orElseThrow();
            assertThat(ok.body().get("pricePaid")).as("본문 price 는 쓰지 않음").isEqualTo(200);
            assertThat(results.stream().filter(r -> r.status() == 422).findFirst().orElseThrow().code()).isEqualTo("INSUFFICIENT_COIN");
        } finally {
            pool.shutdownNow();
        }
        assertThat(balance(me)).isZero();
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id = ?::uuid AND reason_type = 'DRAWN_VEHICLE_SAVE'", me.id())).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM drawn_vehicles WHERE owner_player_id = ?::uuid", me.id())).isEqualTo(1);
    }
}
