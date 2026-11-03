package com.ssafy.seoulisland.customization;

import static com.ssafy.seoulisland.support.CustomizationFixtures.data;
import static com.ssafy.seoulisland.support.CustomizationFixtures.key;
import static com.ssafy.seoulisland.support.CustomizationFixtures.stockDecal;
import static com.ssafy.seoulisland.support.CustomizationFixtures.uploadDecal;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.LinkedHashMap;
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
import com.ssafy.seoulisland.support.GenerationFixtures;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.PropertyFixtures;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 차량 꾸미기 REST (docs/api/vehicle-customization-api.md §2~§5).
 *
 * <p>진짜 서버에 세션 쿠키·Idempotency-Key 를 붙여 보낸다. 지켜야 할 것: 남의 차·preset·파일에 닿지 못한다,
 * 잘못된 JSON 은 저장되지 않는다, 늦은 저장이 최신 편집을 덮지 못한다, 같은 키 재시도는 한 번만 실행된다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class VehicleCustomizationApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    private CustomizationFixtures fx;
    private ApiClient api;

    private CustomizationFixtures fx() {
        if (fx == null) {
            api = new ApiClient(port);
            fx = new CustomizationFixtures(api, jdbc);
        }
        return fx;
    }

    // --- 기준 차량 ------------------------------------------------------------

    @Test
    @DisplayName("차 보유 대수 제한이 없다: 이미 차가 있어도 차고 없이 기준 차량을 받을 수 있다")
    void 기준_차량_보유_한도_없음() {
        Player me = fx().newPlayer();
        String jobId = new GenerationFixtures(api, jdbc).succeededJob(me.session());
        assertThat(fx().call(me, "POST", "/api/v1/generation-jobs/" + jobId + "/save", null, key()).status()).isEqualTo(201);

        Res base = fx().call(me, "POST", "/api/v1/me/base-vehicle", null, key());
        assertThat(base.status()).as(base.body().toString()).isEqualTo(201);
        assertThat(count("SELECT count(*) FROM vehicle_instances WHERE procedural_creator_player_id = ?::uuid", me.id())).isEqualTo(1);
    }

    @Test
    @DisplayName("기준 차량은 한 번만 생기고 기본 preset 이 장착된다. 같은 키는 처음 응답을 그대로, 다른 키는 200")
    void 기준_차량() {
        Player me = fx().newPlayer();
        String k = key();
        Res first = fx().call(me, "POST", "/api/v1/me/base-vehicle", null, k);
        assertThat(first.status()).as(first.body().toString()).isEqualTo(201);
        assertThat(first.body().get("appearanceKind")).isEqualTo("PROCEDURAL");
        assertThat(first.body().get("created")).isEqualTo(true);
        assertThat(first.child("vehicleTemplate")).containsEntry("code", "seoul-car").containsEntry("version", 1);
        String vehicle = (String) first.body().get("vehicleAssetId");
        String active = (String) first.body().get("activeCustomizationId");
        assertThat(active).isNotNull();

        Res replay = fx().call(me, "POST", "/api/v1/me/base-vehicle", null, k);
        assertThat(replay.status()).isEqualTo(201);
        assertThat(replay.body()).isEqualTo(first.body());

        Res again = fx().call(me, "POST", "/api/v1/me/base-vehicle", null, key());
        assertThat(again.status()).isEqualTo(200);
        assertThat(again.body().get("vehicleAssetId")).isEqualTo(vehicle);
        assertThat(again.body().get("created")).isEqualTo(false);
        assertThat(count("SELECT count(*) FROM vehicle_instances WHERE procedural_creator_player_id = ?::uuid", me.id()))
                .isEqualTo(1);

        assertThat(fx().call(me, "POST", "/api/v1/me/base-vehicle", null, null).code()).isEqualTo("INVALID_REQUEST");

        // 기본 preset: 분홍 · 흰색 · matte · decal 없음 · manual
        Res preset = fx().get(me, "/api/v1/customizations/" + active);
        assertThat(preset.status()).isEqualTo(200);
        assertThat(preset.body().get("active")).isEqualTo(true);
        assertThat(preset.child("data")).containsEntry("bodyColor", "#FF8FA3").containsEntry("secondaryColor", "#FFFFFF")
                .containsEntry("finish", "matte").containsEntry("source", "manual");
        assertThat((List<?>) preset.child("data").get("decals")).isEmpty();
        assertThat(jdbc.queryForObject("SELECT appearance_config_json::text FROM vehicle_instances WHERE owned_asset_id = ?::uuid",
                String.class, vehicle)).as("새 경로는 레거시 컬럼에 쓰지 않는다").isEqualTo("{}");
    }

    @Test
    @DisplayName("내 차 목록에 appearanceKind · customizable · activeCustomizationId 가 붙는다 (GLB 는 잠김)")
    void 내_차_목록_확장() {
        Player me = fx().newPlayer();
        String procedural = fx().baseVehicle(me);
        String glb = savedGlbVehicle(me);

        Res list = fx().get(me, "/api/v1/me/assets?type=VEHICLE");
        Map<String, Object> p = item(list, procedural);
        Map<String, Object> g = item(list, glb);
        assertThat(p).containsEntry("appearanceKind", "PROCEDURAL").containsEntry("customizable", true);
        assertThat(p.get("activeCustomizationId")).isNotNull();
        assertThat(p).containsKeys("assetId", "assetType", "lifecycleStatus", "vehicleTemplate", "glbUrl", "thumbnailUrl",
                "createdAt");
        assertThat(g).containsEntry("appearanceKind", "GLB").containsEntry("customizable", false);
        assertThat(g.get("activeCustomizationId")).isNull();
        assertThat(g.get("glbUrl")).isNotNull();

        // GLB 차는 템플릿·목록·생성 모두 INCOMPATIBLE_TEMPLATE
        assertThat(fx().get(me, "/api/v1/vehicles/" + glb + "/template").code()).isEqualTo("INCOMPATIBLE_TEMPLATE");
        assertThat(fx().get(me, "/api/v1/vehicles/" + glb + "/customizations").code()).isEqualTo("INCOMPATIBLE_TEMPLATE");
        Res create = create(me, glb, data(glb), null, false, key());
        assertThat(create.status()).isEqualTo(422);
        assertThat(create.code()).isEqualTo("INCOMPATIBLE_TEMPLATE");
    }

    // --- 템플릿 ---------------------------------------------------------------

    @Test
    @DisplayName("템플릿은 manifest 그대로와 stock decal 목록(경로 없이 해시)을 준다. 남의 차는 404")
    void 템플릿() {
        Player me = fx().newPlayer();
        Player other = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);

        Res template = fx().get(me, "/api/v1/vehicles/" + vehicle + "/template");
        assertThat(template.status()).isEqualTo(200);
        assertThat(template.body()).containsEntry("templateCode", "seoul-car").containsEntry("templateVersion", 1);
        assertThat(template.child("manifest")).containsEntry("kind", "VehicleTemplate");
        List<Object> stocks = template.list("stockDecals");
        assertThat(stocks).hasSize(9);
        @SuppressWarnings("unchecked")
        Map<String, Object> stripe = (Map<String, Object>) stocks.get(0);
        assertThat(stripe).containsKeys("stockId", "label", "width", "height", "tint", "rawRgbaSha256")
                .doesNotContainKey("path");

        assertThat(fx().get(other, "/api/v1/vehicles/" + vehicle + "/template").status()).isEqualTo(404);
        assertThat(fx().get(me, "/api/v1/vehicles/" + UUID.randomUUID() + "/template").status()).isEqualTo(404);
    }

    // --- CRUD -----------------------------------------------------------------

    @Test
    @DisplayName("생성 · 조회 · 수정 · 복제 · 삭제 · 목록 커서가 계약대로 동작한다")
    void CRUD() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);

        Res created = create(me, vehicle, data(vehicle), "빨간 줄무늬", false, key());
        assertThat(created.status()).as(created.body().toString()).isEqualTo(201);
        String id = (String) created.body().get("customizationId");
        assertThat(created.body()).containsEntry("name", "빨간 줄무늬").containsEntry("version", 1)
                .containsEntry("active", false).containsEntry("templateCode", "seoul-car");
        assertThat(created.child("preview")).containsEntry("left", null).containsEntry("right", null);
        assertThat(created.list("decalFiles")).isEmpty();

        Res unnamed = create(me, vehicle, data(vehicle), null, false, key());
        assertThat(unnamed.body().get("name")).isEqualTo("꾸미기 3");

        Map<String, Object> changed = data(vehicle);
        changed.put("bodyColor", "#00AA00");
        Res patched = fx().call(me, "PATCH", "/api/v1/customizations/" + id,
                Map.of("version", 1, "name", "초록", "data", changed), null);
        assertThat(patched.status()).as(patched.body().toString()).isEqualTo(200);
        assertThat(patched.body()).containsEntry("version", 2).containsEntry("name", "초록");
        assertThat(patched.child("data")).containsEntry("bodyColor", "#00AA00");

        Res renamed = fx().call(me, "PATCH", "/api/v1/customizations/" + id, Map.of("version", 2, "name", "  이름만  "), null);
        assertThat(renamed.body()).containsEntry("version", 3).containsEntry("name", "이름만");
        assertThat(renamed.child("data")).containsEntry("bodyColor", "#00AA00");
        assertThat(fx().call(me, "PATCH", "/api/v1/customizations/" + id, Map.of("version", 3), null).code())
                .isEqualTo("INVALID_REQUEST");

        Res cloned = fx().call(me, "POST", "/api/v1/customizations/" + id + "/clone", null, key());
        assertThat(cloned.status()).as(cloned.body().toString()).isEqualTo(201);
        assertThat(cloned.body()).containsEntry("version", 1).containsEntry("active", false)
                .containsEntry("name", "이름만 복사본");
        assertThat(cloned.child("data")).isEqualTo(renamed.child("data"));
        Res namedClone = fx().call(me, "POST", "/api/v1/customizations/" + id + "/clone", Map.of("name", "복사본"), key());
        assertThat(namedClone.body().get("name")).isEqualTo("복사본");

        // 목록: 기본 + 생성 2 + 복제 2 = 5, (created_at DESC, id DESC) 커서
        List<String> seen = new ArrayList<>();
        String cursor = null;
        do {
            Res page = fx().get(me, "/api/v1/vehicles/" + vehicle + "/customizations?size=2"
                    + (cursor == null ? "" : "&cursor=" + cursor));
            assertThat(page.status()).isEqualTo(200);
            assertThat(page.list("items").size()).isLessThanOrEqualTo(2);
            page.list("items").forEach(row -> seen.add((String) ((Map<?, ?>) row).get("customizationId")));
            cursor = (String) page.body().get("nextCursor");
        } while (cursor != null);
        assertThat(seen).hasSize(5).doesNotHaveDuplicates().contains(id);
        assertThat(fx().get(me, "/api/v1/vehicles/" + vehicle + "/customizations?cursor=zzz").code()).isEqualTo("INVALID_REQUEST");
        assertThat(fx().get(me, "/api/v1/vehicles/" + vehicle + "/customizations?size=51").code()).isEqualTo("INVALID_REQUEST");

        Res deleted = fx().call(me, "DELETE", "/api/v1/customizations/" + id + "?version=3", null, null);
        assertThat(deleted.status()).isEqualTo(204);
        assertThat(fx().get(me, "/api/v1/customizations/" + id).status()).isEqualTo(404);
    }

    @Test
    @DisplayName("기준 차량이 아닌 경로로 생긴 절차형 차도 처음 목록을 열면 기본 preset 하나가 생기고 장착된다")
    void 처음_열면_기본_preset() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        jdbc.update("UPDATE vehicle_instances SET active_customization_id = NULL WHERE owned_asset_id = ?::uuid", vehicle);
        jdbc.update("DELETE FROM vehicle_customizations WHERE vehicle_asset_id = ?::uuid", vehicle);

        Res list = fx().get(me, "/api/v1/vehicles/" + vehicle + "/customizations");
        assertThat(list.list("items")).hasSize(1);
        @SuppressWarnings("unchecked")
        Map<String, Object> only = (Map<String, Object>) list.list("items").get(0);
        assertThat(only.get("active")).isEqualTo(true);
        assertThat(fx().get(me, "/api/v1/vehicles/" + vehicle + "/customizations").list("items")).hasSize(1);
    }

    @Test
    @DisplayName("장착 preset 변경 후 다시 읽으면 복원되고, 주행 차량 응답에 장착 preset 이 실린다")
    void 장착과_복원() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        Map<String, Object> red = data(vehicle);
        red.put("bodyColor", "#FF0000");
        String id = (String) create(me, vehicle, red, "빨강", false, key()).body().get("customizationId");

        assertThat(activate(me, vehicle, id, 2).code()).isEqualTo("VERSION_CONFLICT");
        Res activated = activate(me, vehicle, id, 1);
        assertThat(activated.status()).as(activated.body().toString()).isEqualTo(200);
        assertThat(activated.body()).containsEntry("vehicleAssetId", vehicle).containsEntry("customizationId", id)
                .containsEntry("version", 1);
        assertThat(activated.body().get("updatedAt")).isNotNull();

        // 새로고침 = 다시 읽기
        assertThat(fx().get(me, "/api/v1/customizations/" + id).body().get("active")).isEqualTo(true);
        assertThat(item(fx().get(me, "/api/v1/me/assets?type=VEHICLE"), vehicle).get("activeCustomizationId")).isEqualTo(id);

        String world = jdbc.queryForObject("SELECT id::text FROM worlds WHERE code='seoul-island'", String.class);
        Res put = api.send("PUT", "/api/v1/me/worlds/" + world + "/active-vehicle", Map.of("vehicleAssetId", vehicle),
                me.session());
        assertThat(put.status()).isEqualTo(200);
        assertThat(put.body().get("appearanceKind")).isEqualTo("PROCEDURAL");
        assertThat(put.child("activeCustomization").get("customizationId")).isEqualTo(id);
        Res driving = fx().get(me, "/api/v1/me/worlds/" + world + "/active-vehicle");
        assertThat(driving.body().get("appearanceKind")).isEqualTo("PROCEDURAL");
        assertThat(driving.body().get("glbUrl")).isNull();
        assertThat(driving.child("activeCustomization").get("customizationId")).isEqualTo(id);
        @SuppressWarnings("unchecked")
        Map<String, Object> drivingData = (Map<String, Object>) driving.child("activeCustomization").get("data");
        assertThat(drivingData).containsEntry("bodyColor", "#FF0000");
        assertThat(driving.child("vehicleTemplate").get("code")).isEqualTo("seoul-car");

        // GLB 차는 전과 같다
        String glb = savedGlbVehicle(me);
        Res glbPut = api.send("PUT", "/api/v1/me/worlds/" + world + "/active-vehicle", Map.of("vehicleAssetId", glb),
                me.session());
        assertThat(glbPut.body().get("appearanceKind")).isEqualTo("GLB");
        assertThat(glbPut.body().get("activeCustomization")).isNull();
        Res glbDriving = fx().get(me, "/api/v1/me/worlds/" + world + "/active-vehicle");
        assertThat(glbDriving.body().get("appearanceKind")).isEqualTo("GLB");
        assertThat(glbDriving.body().get("activeCustomization")).isNull();
        assertThat(glbDriving.body().get("glbUrl")).isNotNull();
    }

    @Autowired
    private com.ssafy.seoulisland.generation.save.SaveService saveService;

    @Test
    @DisplayName("기본 차 지급이 꺼진 운영: 예전 무료 기본 차는 고른 차가 아니고 다시 고를 수도 없다. 산 차(GLB)는 그대로")
    void 예전_기본_차는_탈_수_없다() {
        Player me = fx().newPlayer();
        String base = fx().baseVehicle(me); // 지급이 켜져 있던 예전에 받은 차
        String world = jdbc.queryForObject("SELECT id::text FROM worlds WHERE code='seoul-island'", String.class);
        assertThat(api.send("PUT", "/api/v1/me/worlds/" + world + "/active-vehicle", Map.of("vehicleAssetId", base),
                me.session()).status()).isEqualTo(200);
        String glb = savedGlbVehicle(me);
        org.springframework.test.util.ReflectionTestUtils.setField(saveService, "baseGrantEnabled", false); // 운영과 같게
        try {
            // 골라 둔 채로 들어와도 "아직 안 고름" → 게임은 차를 내주지 않고 매장으로 안내
            Res driving = fx().get(me, "/api/v1/me/worlds/" + world + "/active-vehicle");
            assertThat(driving.status()).isEqualTo(200);
            assertThat(driving.body().get("vehicleAssetId")).isNull();
            Res again = api.send("PUT", "/api/v1/me/worlds/" + world + "/active-vehicle", Map.of("vehicleAssetId", base),
                    me.session());
            assertThat(again.code()).as(again.body().toString()).isEqualTo("INVALID_STATE_TRANSITION");
            // 산 차는 고르고 탈 수 있다
            assertThat(api.send("PUT", "/api/v1/me/worlds/" + world + "/active-vehicle", Map.of("vehicleAssetId", glb),
                    me.session()).status()).isEqualTo(200);
            assertThat(fx().get(me, "/api/v1/me/worlds/" + world + "/active-vehicle").body().get("vehicleAssetId")).isEqualTo(glb);
        } finally {
            org.springframework.test.util.ReflectionTestUtils.setField(saveService, "baseGrantEnabled", true);
        }
    }

    @Test
    @DisplayName("마지막 preset 은 지울 수 없고 오래된 version 은 VERSION_CONFLICT (currentVersion)")
    void 삭제_가드와_버전() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        String defaultId = activeId(me, vehicle);

        Res last = fx().call(me, "DELETE", "/api/v1/customizations/" + defaultId + "?version=1", null, null);
        assertThat(last.code()).isEqualTo("LAST_CUSTOMIZATION"); // 하나뿐이면 장착 중이어도 마지막 규칙이 먼저

        String second = (String) create(me, vehicle, data(vehicle), null, false, key()).body().get("customizationId");
        assertThat(activate(me, vehicle, second, 1).status()).isEqualTo(200);
        // 장착을 옮긴 뒤 기본 preset 은 지울 수 있지만, 남은 하나(장착)는 지울 수 없다
        Res stale = fx().call(me, "DELETE", "/api/v1/customizations/" + defaultId + "?version=7", null, null);
        assertThat(stale.status()).isEqualTo(409);
        assertThat(stale.code()).isEqualTo("VERSION_CONFLICT");
        assertThat(((Number) stale.details().get("currentVersion")).longValue()).isEqualTo(1);
        assertThat(fx().call(me, "DELETE", "/api/v1/customizations/" + defaultId, null, null).code())
                .isEqualTo("INVALID_REQUEST");
        assertThat(fx().call(me, "DELETE", "/api/v1/customizations/" + defaultId + "?version=1", null, null).status())
                .isEqualTo(204);

        // 장착 해제를 DB 로 흉내 내 "마지막 preset" 규칙만 본다
        jdbc.update("UPDATE vehicle_instances SET active_customization_id = NULL WHERE owned_asset_id = ?::uuid", vehicle);
        assertThat(fx().call(me, "DELETE", "/api/v1/customizations/" + second + "?version=1", null, null).code())
                .isEqualTo("LAST_CUSTOMIZATION");

        // 늦은 PATCH 는 최신 편집을 덮지 못한다
        Res first = fx().call(me, "PATCH", "/api/v1/customizations/" + second, Map.of("version", 1, "name", "먼저"), null);
        assertThat(first.status()).isEqualTo(200);
        Res late = fx().call(me, "PATCH", "/api/v1/customizations/" + second, Map.of("version", 1, "name", "늦게"), null);
        assertThat(late.status()).isEqualTo(409);
        assertThat(late.code()).isEqualTo("VERSION_CONFLICT");
        assertThat(((Number) late.details().get("currentVersion")).longValue()).isEqualTo(2);
        assertThat(fx().get(me, "/api/v1/customizations/" + second).body().get("name")).isEqualTo("먼저");
    }

    @Test
    @DisplayName("차량당 preset 20개를 넘기면 PRESET_LIMIT")
    void preset_상한() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        for (int i = 0; i < 19; i++) {
            assertThat(create(me, vehicle, data(vehicle), null, false, key()).status()).isEqualTo(201);
        }
        Res over = create(me, vehicle, data(vehicle), null, false, key());
        assertThat(over.status()).isEqualTo(409);
        assertThat(over.code()).isEqualTo("PRESET_LIMIT");
        String any = activeId(me, vehicle);
        assertThat(fx().call(me, "POST", "/api/v1/customizations/" + any + "/clone", null, key()).code())
                .isEqualTo("PRESET_LIMIT");
    }

    // --- 멱등성 ---------------------------------------------------------------

    @Test
    @DisplayName("생성·복제: 같은 키 + 같은 본문은 한 번만, 같은 키 + 다른 본문은 IDEMPOTENCY_KEY_REUSED, 키 없으면 400")
    void 멱등성() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        String k = key();
        Res first = create(me, vehicle, data(vehicle), "하나", false, k);
        Res replay = create(me, vehicle, data(vehicle), "하나", false, k);
        assertThat(replay.status()).isEqualTo(201);
        assertThat(replay.body().get("customizationId")).isEqualTo(first.body().get("customizationId"));
        assertThat(count("SELECT count(*) FROM vehicle_customizations WHERE vehicle_asset_id = ?::uuid", vehicle))
                .isEqualTo(2);
        Res reused = create(me, vehicle, data(vehicle), "다른 이름", false, k);
        assertThat(reused.status()).isEqualTo(409);
        assertThat(reused.code()).isEqualTo("IDEMPOTENCY_KEY_REUSED");
        assertThat(create(me, vehicle, data(vehicle), "x", false, null).code()).isEqualTo("INVALID_REQUEST");
        assertThat(create(me, vehicle, data(vehicle), "x", false, "k".repeat(101)).code()).isEqualTo("INVALID_REQUEST");

        String id = (String) first.body().get("customizationId");
        String ck = key();
        Res clone = fx().call(me, "POST", "/api/v1/customizations/" + id + "/clone", Map.of("name", "c"), ck);
        Res cloneReplay = fx().call(me, "POST", "/api/v1/customizations/" + id + "/clone", Map.of("name", "c"), ck);
        assertThat(cloneReplay.status()).isEqualTo(201);
        assertThat(cloneReplay.body().get("customizationId")).isEqualTo(clone.body().get("customizationId"));
        assertThat(fx().call(me, "POST", "/api/v1/customizations/" + id + "/clone", Map.of("name", "d"), ck).code())
                .isEqualTo("IDEMPOTENCY_KEY_REUSED");
        assertThat(fx().call(me, "POST", "/api/v1/customizations/" + id + "/clone", null, null).code())
                .isEqualTo("INVALID_REQUEST");

        // 실패한 요청은 기록되지 않는다 — 고친 뒤 같은 키로 다시 보낼 수 있다
        String fk = key();
        Map<String, Object> bad = data(vehicle);
        bad.put("bodyColor", "red");
        assertThat(create(me, vehicle, bad, "y", false, fk).code()).isEqualTo("INVALID_CUSTOMIZATION");
        assertThat(create(me, vehicle, data(vehicle), "y", false, fk).status()).isEqualTo(201);
    }

    // --- 소유권 ---------------------------------------------------------------

    @Test
    @DisplayName("남의 차·preset 은 어디서도 404 이고, 남의 preset 을 내 차에 장착할 수 없다")
    void 소유권() {
        Player me = fx().newPlayer();
        Player other = fx().newPlayer();
        String mine = fx().baseVehicle(me);
        String theirs = fx().baseVehicle(other);
        String theirPreset = activeId(other, theirs);

        assertThat(fx().get(me, "/api/v1/vehicles/" + theirs + "/customizations").status()).isEqualTo(404);
        assertThat(fx().get(me, "/api/v1/customizations/" + theirPreset).status()).isEqualTo(404);
        assertThat(create(me, theirs, data(theirs), null, false, key()).status()).isEqualTo(404);
        assertThat(fx().call(me, "PATCH", "/api/v1/customizations/" + theirPreset, Map.of("version", 1, "name", "x"), null)
                .status()).isEqualTo(404);
        assertThat(fx().call(me, "DELETE", "/api/v1/customizations/" + theirPreset + "?version=1", null, null).status())
                .isEqualTo(404);
        assertThat(fx().call(me, "POST", "/api/v1/customizations/" + theirPreset + "/clone", null, key()).status())
                .isEqualTo(404);
        assertThat(activate(me, mine, theirPreset, 1).status()).isEqualTo(404);
        assertThat(activate(me, theirs, theirPreset, 1).status()).isEqualTo(404);
        assertThat(fx().call(me, "PUT", "/api/v1/customizations/" + theirPreset + "/artifacts/left",
                Map.of("version", 1, "fileId", UUID.randomUUID(), "rawRgbaSha256", "a".repeat(64)), null).status())
                .isEqualTo(404);

        // 같은 사람의 다른 차 preset 도 이 차 기준으로는 없음
        String glb = savedGlbVehicle(me);
        assertThat(activate(me, glb, activeId(me, mine), 1).code()).isEqualTo("INCOMPATIBLE_TEMPLATE");

        // 차가 아닌 자산
        String property = jdbc.queryForObject("""
                INSERT INTO owned_assets (asset_type, owner_player_id, lifecycle_status) VALUES ('PROPERTY', ?::uuid, 'ACTIVE')
                RETURNING id::text""", String.class, me.id());
        assertThat(fx().get(me, "/api/v1/vehicles/" + property + "/customizations").status()).isEqualTo(404);
        assertThat(create(me, property, data(property), null, false, key()).status()).isEqualTo(404);

        // data.vehicleAssetId 가 본문 차량과 다르면 거부
        Res mismatch = create(me, mine, data(theirs), null, false, key());
        assertThat(mismatch.code()).isEqualTo("INVALID_CUSTOMIZATION");
        assertThat(mismatch.details().get("path")).isEqualTo("/vehicleAssetId");

        // 쓸 수 없는 차(정지)는 바꾸는 요청이 422
        jdbc.update("UPDATE owned_assets SET lifecycle_status = 'SUSPENDED' WHERE id = ?::uuid", mine);
        assertThat(create(me, mine, data(mine), null, false, key()).code()).isEqualTo("INVALID_STATE_TRANSITION");
    }

    // --- 검증 -----------------------------------------------------------------

    @Test
    @DisplayName("잘못된 Customization 은 400 INVALID_CUSTOMIZATION(path, reason), 깨진 JSON 은 INVALID_REQUEST")
    void 검증() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);

        assertInvalid(me, vehicle, d -> d.put("wheelId", "w1"), "/wheelId");
        assertInvalid(me, vehicle, d -> d.put("bodyColor", "#c61e32"), "/bodyColor");
        assertInvalid(me, vehicle, d -> d.put("bodyColor", null), "/bodyColor");
        assertInvalid(me, vehicle, d -> d.put("finish", "chrome"), "/finish");
        assertInvalid(me, vehicle, d -> d.put("source", "auto"), "/source");
        assertInvalid(me, vehicle, d -> decal0(d).put("x", 1.01), "/decals/0/x");
        assertInvalid(me, vehicle, d -> decal0(d).put("y", -0.1), "/decals/0/y");
        assertInvalid(me, vehicle, d -> decal0(d).put("scale", 0), "/decals/0/scale");
        assertInvalid(me, vehicle, d -> decal0(d).put("opacity", 1.5), "/decals/0/opacity");
        assertInvalid(me, vehicle, d -> decal0(d).put("tint", "red"), "/decals/0/tint");
        assertInvalid(me, vehicle, d -> decal0(d).put("rotation", "15"), "/decals/0/rotation");
        assertInvalid(me, vehicle, d -> decal0(d).put("ref", Map.of("kind", "stock", "stockId", "unicorn-1")),
                "/decals/0/ref/stockId");
        assertInvalid(me, vehicle, d -> {
            List<Object> decals = new ArrayList<>();
            for (int i = 0; i < 11; i++) {
                decals.add(stockDecal("star-01"));
            }
            d.put("decals", decals);
        }, "/decals");
        assertInvalid(me, vehicle, d -> d.put("pad", "x".repeat(17_000)), "");

        Res noData = fx().call(me, "POST", "/api/v1/customizations", Map.of("vehicleAssetId", vehicle), key());
        assertThat(noData.code()).isEqualTo("INVALID_CUSTOMIZATION");
        Res wrongTemplate = create(me, vehicle, with(data(vehicle), d -> d.put("templateVersion", 2)), null, false, key());
        assertThat(wrongTemplate.code()).isEqualTo("INCOMPATIBLE_TEMPLATE");

        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Cookie", me.session());
        headers.put("Idempotency-Key", key());
        Res broken = api.sendWithHeaders("POST", "/api/v1/customizations", null, headers);
        assertThat(broken.status()).isEqualTo(400);

        // rotation 정규화: 190 은 -170 으로 저장
        Res rotated = create(me, vehicle, with(data(vehicle), d -> decal0(d).put("rotation", 190)), null, false, key());
        assertThat(rotated.status()).isEqualTo(201);
        @SuppressWarnings("unchecked")
        Map<String, Object> savedDecal = (Map<String, Object>) ((List<?>) rotated.child("data").get("decals")).get(0);
        assertThat(((Number) savedDecal.get("rotation")).doubleValue()).isEqualTo(-170);

        // source 전이: mixed -> image 거부, image -> mixed 허용
        Res image = create(me, vehicle, with(data(vehicle), d -> d.put("source", "image")), null, false, key());
        String id = (String) image.body().get("customizationId");
        Res mixed = fx().call(me, "PATCH", "/api/v1/customizations/" + id,
                Map.of("version", 1, "data", with(data(vehicle), d -> d.put("source", "mixed"))), null);
        assertThat(mixed.status()).isEqualTo(200);
        Res back = fx().call(me, "PATCH", "/api/v1/customizations/" + id,
                Map.of("version", 2, "data", with(data(vehicle), d -> d.put("source", "image"))), null);
        assertThat(back.code()).isEqualTo("INVALID_CUSTOMIZATION");
        assertThat(back.details().get("path")).isEqualTo("/source");

        // 이름 규칙
        assertThat(create(me, vehicle, data(vehicle), "가".repeat(41), false, key()).code()).isEqualTo("INVALID_REQUEST");
        assertThat(create(me, vehicle, data(vehicle), "   ", false, key()).code()).isEqualTo("INVALID_REQUEST");
        assertThat(count("SELECT count(*) FROM vehicle_customizations WHERE vehicle_asset_id = ?::uuid", vehicle))
                .as("거부된 요청은 아무것도 저장하지 않는다").isEqualTo(3);
    }

    // --- decal derivative -----------------------------------------------------

    @Test
    @DisplayName("decal 원본은 metadata 없는 RGBA PNG derivative 로 다시 만들고 같은 원본이면 같은 derivative(200)")
    void decal_derivative() throws Exception {
        Player me = fx().newPlayer();
        byte[] withText = withTextChunk(CustomizationFixtures.png(40, 30, true));
        String source = fx().upload(me, withText, "image/png");

        Res made = fx().call(me, "POST", "/api/v1/customization-decals", Map.of("fileId", source), null);
        assertThat(made.status()).as(made.body().toString()).isEqualTo(201);
        assertThat(made.body()).containsEntry("width", 40).containsEntry("height", 30);
        assertThat((String) made.body().get("url")).startsWith("http");
        assertThat(made.body().get("urlExpiresAt")).isNotNull();
        String derivative = (String) made.body().get("fileId");
        assertThat(derivative).isNotEqualTo(source);

        byte[] stored = storedBytes(derivative);
        assertThat(new String(stored, java.nio.charset.StandardCharsets.ISO_8859_1)).doesNotContain("tEXt")
                .doesNotContain("secret-comment");
        assertThat(stored[25]).as("color type 6 = RGBA").isEqualTo((byte) 6);
        assertThat(stored[24]).as("8bit").isEqualTo((byte) 8);
        assertThat(made.body().get("rawRgbaSha256"))
                .isEqualTo(RgbaImages.sha256(RgbaImages.rawRgba(javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(stored)))));
        assertThat(jdbc.queryForObject("SELECT purpose FROM uploaded_files WHERE id = ?::uuid", String.class, derivative))
                .isEqualTo("CUSTOMIZATION_DECAL");

        Res again = fx().call(me, "POST", "/api/v1/customization-decals", Map.of("fileId", source), null);
        assertThat(again.status()).isEqualTo(200);
        assertThat(again.body().get("fileId")).isEqualTo(derivative);

        // JPEG 은 불투명 RGBA PNG 로
        Res jpeg = fx().decal(me, CustomizationFixtures.jpeg(64, 64), "image/jpeg");
        assertThat(jpeg.status()).isEqualTo(201);
        byte[] jpegStored = storedBytes((String) jpeg.body().get("fileId"));
        assertThat(jpegStored[1]).isEqualTo((byte) 'P');
        assertThat(jpegStored[25]).isEqualTo((byte) 6);

        // 긴 변 1024 초과는 비율을 지켜 줄인다
        byte[] big = CustomizationFixtures.png(1500, 300, false);
        Res scaled = fx().decal(me, big, "image/png");
        assertThat(scaled.status()).isEqualTo(201);
        assertThat(scaled.body()).containsEntry("width", 1024).containsEntry("height", 205);

        // 남의 파일 · 없는 파일 · finalize 전 · derivative 를 원본으로 · WebP
        Player other = fx().newPlayer();
        assertThat(fx().call(other, "POST", "/api/v1/customization-decals", Map.of("fileId", source), null).code())
                .isEqualTo("FILE_NOT_OWNED");
        assertThat(fx().call(me, "POST", "/api/v1/customization-decals", Map.of("fileId", UUID.randomUUID()), null)
                .status()).isEqualTo(404);
        assertThat(fx().call(me, "POST", "/api/v1/customization-decals", Map.of("fileId", derivative), null).code())
                .isEqualTo("FILE_NOT_OWNED");
        String pending = pendingUpload(me);
        assertThat(fx().call(me, "POST", "/api/v1/customization-decals", Map.of("fileId", pending), null).code())
                .isEqualTo("FILE_NOT_OWNED");
        Res webp = fx().decal(me, CustomizationFixtures.shared("fixtures/photos/red-car.webp"), "image/webp");
        assertThat(webp.code()).isEqualTo("UNSUPPORTED_IMAGE");
    }

    @Test
    @DisplayName("preset 의 upload 참조는 내 derivative 만 받고, 응답에 signed URL 이 실린다")
    void upload_참조() {
        Player me = fx().newPlayer();
        Player other = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        String source = fx().upload(me, CustomizationFixtures.png(32, 32, true), "image/png");
        String derivative = (String) fx().call(me, "POST", "/api/v1/customization-decals", Map.of("fileId", source), null)
                .body().get("fileId");
        String theirs = (String) fx().decal(other, CustomizationFixtures.png(20, 20, true), "image/png").body().get("fileId");

        Res viaSource = create(me, vehicle, with(data(vehicle), d -> addDecal(d, uploadDecal(source))), null, false, key());
        assertThat(viaSource.status()).isEqualTo(404);
        assertThat(viaSource.code()).isEqualTo("FILE_NOT_OWNED");
        Res viaOther = create(me, vehicle, with(data(vehicle), d -> addDecal(d, uploadDecal(theirs))), null, false, key());
        assertThat(viaOther.code()).isEqualTo("FILE_NOT_OWNED");

        Res ok = create(me, vehicle, with(data(vehicle), d -> addDecal(d, uploadDecal(derivative))), null, false, key());
        assertThat(ok.status()).as(ok.body().toString()).isEqualTo(201);
        assertThat(ok.list("decalFiles")).hasSize(1);
        @SuppressWarnings("unchecked")
        Map<String, Object> file = (Map<String, Object>) ok.list("decalFiles").get(0);
        assertThat(file).containsEntry("fileId", derivative).containsEntry("width", 32).containsKeys("url", "urlExpiresAt",
                "rawRgbaSha256");
        assertThat(file).doesNotContainKeys("storageKey", "sourceFileId");
        assertThat(jdbc.queryForObject("SELECT expires_at IS NULL FROM uploaded_files WHERE id = ?::uuid", Boolean.class,
                derivative)).as("참조된 derivative 는 영구").isTrue();
    }

    // --- cache artifact -------------------------------------------------------

    @Test
    @DisplayName("cache PNG 는 1024x512 · checksum · raw RGBA 해시 · 현재 version 이 맞아야 연결된다")
    void cache_artifact() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        String preset = activeId(me, vehicle);
        byte[] mask = CustomizationFixtures.shared("templates/seoul-car/v1/body-mask.png");
        String hash = "577193f56a9303ca0c4d22961a6975e272906f1be6b9b6d6bbd4d859f83b7053";
        String file = fx().upload(me, mask, "image/png");

        Res wrongHash = artifact(me, preset, "left", 1, file, "b".repeat(64));
        assertThat(wrongHash.status()).isEqualTo(400);
        assertThat(wrongHash.code()).isEqualTo("UNSUPPORTED_IMAGE");
        String small = fx().upload(me, CustomizationFixtures.png(512, 256, true), "image/png");
        assertThat(artifact(me, preset, "left", 1, small, hash).code()).isEqualTo("UNSUPPORTED_IMAGE");
        assertThat(artifact(me, preset, "top", 1, file, hash).code()).isEqualTo("INVALID_REQUEST");
        assertThat(artifact(me, preset, "left", 9, file, hash).code()).isEqualTo("VERSION_CONFLICT");
        Player other = fx().newPlayer();
        String otherVehicle = fx().baseVehicle(other);
        assertThat(artifact(other, activeId(other, otherVehicle), "left", 1, file, hash).code()).isEqualTo("FILE_NOT_OWNED");

        // finalize 뒤 object 가 바뀌면 checksum 불일치
        String tampered = fx().upload(me, mask, "image/png");
        String key = jdbc.queryForObject("SELECT storage_key FROM uploaded_files WHERE id = ?::uuid", String.class, tampered);
        storage.write(key, CustomizationFixtures.png(1024, 512, true), "image/png");
        assertThat(artifact(me, preset, "left", 1, tampered, hash).code()).isEqualTo("UNSUPPORTED_IMAGE");

        Res ok = artifact(me, preset, "left", 1, file, hash.toUpperCase());
        assertThat(ok.status()).as(ok.body().toString()).isEqualTo(200);
        assertThat(ok.body()).containsEntry("side", "left").containsEntry("rawRgbaSha256", hash);
        assertThat(ok.body().get("url")).isNotNull();

        Res read = fx().get(me, "/api/v1/customizations/" + preset);
        assertThat(read.child("preview").get("right")).isNull();
        @SuppressWarnings("unchecked")
        Map<String, Object> left = (Map<String, Object>) read.child("preview").get("left");
        assertThat(left).containsEntry("rawRgbaSha256", hash);

        // version 이 바뀌면 cache 는 없는 것과 같다
        fx().call(me, "PATCH", "/api/v1/customizations/" + preset, Map.of("version", 1, "name", "새 이름"), null);
        assertThat(fx().get(me, "/api/v1/customizations/" + preset).child("preview").get("left")).isNull();
    }

    // --- 차종 스티커 (로드맵 7단계) ---------------------------------------------

    @Test
    @DisplayName("꾸미기는 맞는 차종을 저장하고, 지금 차종에 안 맞는 장착 · 장착 preset 수정 · 차종 적용은 이유와 함께 409")
    @SuppressWarnings("unchecked")
    void 차종_스티커_호환() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        String defaultId = activeId(me, vehicle);
        jdbc.update("UPDATE players SET coin_balance = 100000 WHERE id = ?::uuid", me.id());
        Res bought = fx().call(me, "POST", "/api/v1/me/vehicle-models/super-italia/purchase", null, key());
        assertThat(bought.status()).as(bought.body().toString()).isEqualTo(201);

        // 높은 자리: 기본 카트(OPEN · seoul-car 박스)에는 맞고, 낮은 슈퍼카 차체(은퇴 차종도 같은 차체) 밖으로 나감
        Map<String, Object> high = data(vehicle);
        Map<String, Object> star = stockDecal("star-01");
        star.putAll(Map.of("x", 0.3, "y", 0.46, "scale", 0.08, "rotation", 0));
        high.put("decals", List.of(star));
        Res created = create(me, vehicle, high, "높은 별", false, key());
        assertThat(created.status()).as(created.body().toString()).isEqualTo(201);
        String highId = (String) created.body().get("customizationId");
        assertThat(created.list("compatibleBodyClasses")).containsExactly("OPEN");
        assertThat(jdbc.queryForObject("SELECT compatible_body_classes FROM vehicle_customizations WHERE id = ?::uuid",
                String.class, highId)).isEqualTo("OPEN");
        assertThat(fx().get(me, "/api/v1/customizations/" + defaultId).list("compatibleBodyClasses"))
                .containsExactly("OPEN", "KEI", "SEDAN", "SUV", "SPORTS");

        // 오픈카에는 장착 가능 → 스포츠카 모델 적용은 막힘 (차종 그대로)
        assertThat(activate(me, vehicle, highId, 1).status()).isEqualTo(200);
        Res blocked = fx().call(me, "PUT", "/api/v1/me/vehicles/" + vehicle + "/model", Map.of("modelCode", "super-italia"), null);
        assertThat(blocked.status()).as(blocked.body().toString()).isEqualTo(409);
        assertThat(blocked.code()).isEqualTo("CHASSIS_INCOMPATIBLE");
        assertThat(String.valueOf(blocked.body().get("message"))).contains("스포츠카").contains("1번");
        assertThat(jdbc.queryForObject("SELECT model_code FROM vehicle_instances WHERE owned_asset_id = ?::uuid",
                String.class, vehicle)).isNull();

        // 스티커 없는 기본 꾸미기로 바꾸면 스포츠카 적용 가능 → 이제 높은 별 장착은 막힘 (이유 · 차종 · 몇 번)
        assertThat(activate(me, vehicle, defaultId, 1).status()).isEqualTo(200);
        assertThat(fx().call(me, "PUT", "/api/v1/me/vehicles/" + vehicle + "/model", Map.of("modelCode", "super-italia"), null)
                .status()).isEqualTo(200);
        Res refused = activate(me, vehicle, highId, 1);
        assertThat(refused.status()).isEqualTo(409);
        assertThat(refused.code()).isEqualTo("CHASSIS_INCOMPATIBLE");
        Map<String, Object> details = (Map<String, Object>) refused.body().get("details");
        assertThat(details).containsEntry("bodyClass", "SPORTS").containsEntry("realModel", "italia")
                .containsEntry("decalIndex", 0).containsEntry("reason", "outside");
        assertThat(String.valueOf(refused.body().get("message"))).isEqualTo("스포츠카에는 스티커 1번이 차체 밖으로 나가요.");
        assertThat(activeId(me, vehicle)).isEqualTo(defaultId);

        // 만들며 장착도 막히고 아무것도 생기지 않음 · 장착 preset 을 안 맞게 고쳐도 막히고 version 그대로
        int before = count("SELECT count(*) FROM vehicle_customizations WHERE vehicle_asset_id = ?::uuid", vehicle);
        assertThat(create(me, vehicle, high, "또 높은 별", true, key()).code()).isEqualTo("CHASSIS_INCOMPATIBLE");
        assertThat(count("SELECT count(*) FROM vehicle_customizations WHERE vehicle_asset_id = ?::uuid", vehicle)).isEqualTo(before);
        Res patch = fx().call(me, "PATCH", "/api/v1/customizations/" + defaultId, Map.of("version", 1, "data", withVehicle(high, vehicle)), null);
        assertThat(patch.code()).isEqualTo("CHASSIS_INCOMPATIBLE");
        assertThat(fx().get(me, "/api/v1/customizations/" + defaultId).body().get("version")).isEqualTo(1);
        // 장착 안 한 preset 은 자유롭게 고칠 수 있다 (편집 중)
        assertThat(fx().call(me, "PATCH", "/api/v1/customizations/" + highId, Map.of("version", 1, "name", "그대로"), null).status())
                .isEqualTo(200);

        // cache PNG 는 어느 차종으로 합성했는지 기록 (모르는 차종 400)
        byte[] mask = CustomizationFixtures.shared("templates/seoul-car/v1/body-mask.png");
        String hash = "577193f56a9303ca0c4d22961a6975e272906f1be6b9b6d6bbd4d859f83b7053";
        String file = fx().upload(me, mask, "image/png");
        assertThat(fx().call(me, "PUT", "/api/v1/customizations/" + defaultId + "/artifacts/left",
                Map.of("version", 1, "fileId", file, "rawRgbaSha256", hash, "bodyClass", "TRUCK"), null).code())
                .isEqualTo("INVALID_REQUEST");
        assertThat(fx().call(me, "PUT", "/api/v1/customizations/" + defaultId + "/artifacts/left",
                Map.of("version", 1, "fileId", file, "rawRgbaSha256", hash, "bodyClass", "SPORTS"), null).status()).isEqualTo(200);
        Map<String, Object> left = (Map<String, Object>) fx().get(me, "/api/v1/customizations/" + defaultId).child("preview").get("left");
        assertThat(left).containsEntry("bodyClass", "SPORTS");
        // 실제 차 모델 옆면으로 합성한 cache 는 그 모델 열쇠도 (모르는 열쇠 · 다른 차종 모델 400)
        for (String bad : List.of("no-such-car", "silver-gt")) {
            assertThat(fx().call(me, "PUT", "/api/v1/customizations/" + defaultId + "/artifacts/left",
                    Map.of("version", 1, "fileId", fx().upload(me, mask, "image/png"), "rawRgbaSha256", hash, "bodyClass", "SPORTS",
                            "realModel", bad), null).code()).as(bad).isEqualTo("INVALID_REQUEST");
        }
        assertThat(fx().call(me, "PUT", "/api/v1/customizations/" + defaultId + "/artifacts/left",
                Map.of("version", 1, "fileId", fx().upload(me, mask, "image/png"), "rawRgbaSha256", hash, "bodyClass", "SPORTS",
                        "realModel", "italia"), null).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT real_model FROM vehicle_customization_artifacts WHERE customization_id = ?::uuid AND side = 'left'",
                String.class, defaultId)).isEqualTo("italia");
        // 내 차 목록에 지금 차종
        assertThat(item(fx().get(me, "/api/v1/me/assets?type=VEHICLE"), vehicle)).containsEntry("bodyClass", "SPORTS")
                .containsEntry("grade", "PREMIUM").containsEntry("modelCode", "super-italia"); // 8단계: 편집기 주행 모습 · 차종 바꾸기
    }

    // --- 11단계: 저장 기록 · 장착 디자인 삭제 · 재시도 -------------------------------

    @Test
    @DisplayName("저장할 때마다 바꿀 수 없는 기록: 버전 · 그때의 차종/등급/모델 · 템플릿 · 데이터 해시, 같은 키 재시도는 한 번만")
    @SuppressWarnings("unchecked")
    void 저장_기록() throws Exception {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        String k = key();
        Res created = create(me, vehicle, data(vehicle), "기록", false, k);
        String id = (String) created.body().get("customizationId");
        assertThat(create(me, vehicle, data(vehicle), "기록", false, k).body().get("customizationId")).isEqualTo(id); // 같은 키 = 같은 preset
        Map<String, Object> snap = (Map<String, Object>) created.body().get("snapshot");
        assertThat(snap).containsEntry("version", 1).containsEntry("bodyClass", "OPEN").containsEntry("gradeCode", "COMMON")
                .containsEntry("modelCode", "open-common").containsEntry("templateCode", "seoul-car").containsEntry("source", "manual");
        String canonical = jdbc.queryForObject("SELECT data_json::text FROM vehicle_customization_snapshots WHERE customization_id = ?::uuid",
                String.class, id);
        assertThat(snap.get("dataSha256")).isEqualTo(RgbaImages.sha256(
                new tools.jackson.databind.json.JsonMapper().writeValueAsString(new tools.jackson.databind.json.JsonMapper().readTree(canonical))
                        .getBytes(java.nio.charset.StandardCharsets.UTF_8)));

        // 차종을 바꾼 뒤 저장하면 그 버전 기록에 새 차종 · 등급
        jdbc.update("UPDATE players SET coin_balance = 100000 WHERE id = ?::uuid", me.id());
        fx().call(me, "POST", "/api/v1/me/vehicle-models/super-italia/purchase", null, key());
        assertThat(fx().call(me, "PUT", "/api/v1/me/vehicles/" + vehicle + "/model", Map.of("modelCode", "super-italia"), null).status()).isEqualTo(200);
        Map<String, Object> changed = data(vehicle);
        changed.put("bodyColor", "#00AA00");
        Res patched = fx().call(me, "PATCH", "/api/v1/customizations/" + id, Map.of("version", 1, "data", changed), null);
        assertThat((Map<String, Object>) patched.body().get("snapshot")).containsEntry("version", 2)
                .containsEntry("bodyClass", "SPORTS").containsEntry("gradeCode", "PREMIUM").containsEntry("modelCode", "super-italia");
        List<Object> versions = fx().get(me, "/api/v1/customizations/" + id + "/versions").list("items");
        assertThat(versions).extracting(v -> ((Map<String, Object>) v).get("version")).containsExactly(2, 1);
        assertThat(((Map<String, Object>) versions.get(1))).containsEntry("bodyClass", "OPEN"); // 지난 기록은 그대로
        assertThat(fx().get(fx().newPlayer(), "/api/v1/customizations/" + id + "/versions").status()).isEqualTo(404);
        assertThat(count("SELECT count(*) FROM vehicle_customization_snapshots WHERE customization_id = ?::uuid", id)).isEqualTo(2);
    }

    @Test
    @DisplayName("사진 후보로 만든 디자인은 출처(분석 작업 · 후보 · 디자인 종류)가 기록되고, 꾸민 출처는 400")
    @SuppressWarnings("unchecked")
    void 사진_출처() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        fx().drainImageJobs();
        String photo = fx().upload(me, CustomizationFixtures.shared("fixtures/photos/red-car.jpg"), "image/jpeg");
        String jobId = (String) fx().call(me, "POST", "/api/v1/vehicle-images/analyze", Map.of("fileId", photo, "vehicleAssetId", vehicle,
                "templateCode", "seoul-car", "templateVersion", 1, "rightsConfirmed", true), key()).body().get("jobId");
        String token = (String) fx().worker("/claim", Map.of(), null).body().get("leaseToken");
        for (String status : List.of("REMOVING_BACKGROUND", "EXTRACTING_STYLE", "GENERATING")) {
            fx().worker("/" + jobId + "/heartbeat", Map.of("attempt", 1, "status", status), token);
        }
        Map<String, Object> design = data(vehicle);
        design.put("source", "image");
        Map<String, Object> candidate = new LinkedHashMap<>(Map.of("candidateId", "racing", "label", "레이싱",
                "customization", design, "metrics", Map.of("style", "racing")));
        assertThat(fx().worker("/" + jobId + "/complete", Map.of("attempt", 1, "candidates", List.of(candidate)), token).status()).isEqualTo(200);

        Map<String, Object> body = new LinkedHashMap<>(Map.of("vehicleAssetId", vehicle, "data", design, "activate", false,
                "origin", Map.of("jobId", jobId, "candidateId", "racing")));
        Res made = fx().call(me, "POST", "/api/v1/customizations", body, key());
        assertThat(made.status()).as(made.body().toString()).isEqualTo(201);
        assertThat((Map<String, Object>) ((Map<String, Object>) made.body().get("snapshot")).get("photo"))
                .containsEntry("jobId", jobId).containsEntry("candidateId", "racing").containsEntry("style", "racing");

        body.put("origin", Map.of("jobId", jobId, "candidateId", "nope"));
        assertThat(fx().call(me, "POST", "/api/v1/customizations", body, key()).code()).isEqualTo("INVALID_REQUEST");
        Map<String, Object> manual = data(vehicle); // source manual 에는 사진 출처를 달 수 없다
        assertThat(fx().call(me, "POST", "/api/v1/customizations", Map.of("vehicleAssetId", vehicle, "data", manual,
                "activate", false, "origin", Map.of("jobId", jobId, "candidateId", "racing")), key()).code()).isEqualTo("INVALID_REQUEST");
        Player other = fx().newPlayer(); // 남의 분석 작업은 출처가 될 수 없다
        String theirVehicle = fx().baseVehicle(other);
        Map<String, Object> theirs = data(theirVehicle);
        theirs.put("source", "image");
        assertThat(fx().call(other, "POST", "/api/v1/customizations", Map.of("vehicleAssetId", theirVehicle, "data", theirs,
                "activate", false, "origin", Map.of("jobId", jobId, "candidateId", "racing")), key()).code()).isEqualTo("INVALID_REQUEST");
    }

    @Test
    @DisplayName("장착 중인 디자인을 지우면 안전한 기본 디자인(스티커 없음)으로 바뀌고, 지운 디자인의 기록은 남는다")
    @SuppressWarnings("unchecked")
    void 장착_디자인_삭제() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        Map<String, Object> starry = data(vehicle);
        starry.put("decals", List.of(stockDecal("star-01")));
        String fancy = (String) create(me, vehicle, starry, "별", true, key()).body().get("customizationId");
        assertThat(activeId(me, vehicle)).isEqualTo(fancy);
        assertThat(fx().call(me, "DELETE", "/api/v1/customizations/" + fancy + "?version=1", null, null).status()).isEqualTo(204);
        String now = activeId(me, vehicle);
        assertThat(now).isNotEqualTo(fancy).isNotNull();
        Res safe = fx().get(me, "/api/v1/customizations/" + now);
        assertThat(safe.body().get("active")).isEqualTo(true);
        assertThat((List<?>) safe.child("data").get("decals")).isEmpty();
        assertThat(safe.list("compatibleBodyClasses")).containsExactly("OPEN", "KEI", "SEDAN", "SUV", "SPORTS");
        assertThat(count("SELECT count(*) FROM vehicle_customization_snapshots WHERE customization_id IS NULL AND vehicle_asset_id = ?::uuid AND name = '별'",
                vehicle)).isEqualTo(1);
    }

    private static Map<String, Object> withVehicle(Map<String, Object> data, String vehicle) {
        Map<String, Object> copy = new LinkedHashMap<>(data);
        copy.put("vehicleAssetId", vehicle);
        return copy;
    }

    // --- 도움 -----------------------------------------------------------------

    @Autowired
    private com.ssafy.seoulisland.storage.ObjectStorage storage;

    private Res create(Player me, String vehicle, Map<String, Object> data, String name, boolean activate, String k) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("vehicleAssetId", vehicle);
        if (name != null) {
            body.put("name", name);
        }
        body.put("data", data);
        body.put("activate", activate);
        return fx().call(me, "POST", "/api/v1/customizations", body, k);
    }

    private Res activate(Player me, String vehicle, String id, long version) {
        return fx().call(me, "PUT", "/api/v1/vehicles/" + vehicle + "/active-customization",
                Map.of("customizationId", id, "version", version), null);
    }

    private Res artifact(Player me, String preset, String side, long version, String fileId, String hash) {
        return fx().call(me, "PUT", "/api/v1/customizations/" + preset + "/artifacts/" + side,
                Map.of("version", version, "fileId", fileId, "rawRgbaSha256", hash), null);
    }

    private String activeId(Player me, String vehicle) {
        return (String) item(fx().get(me, "/api/v1/me/assets?type=VEHICLE"), vehicle).get("activeCustomizationId");
    }

    private void assertInvalid(Player me, String vehicle, java.util.function.Consumer<Map<String, Object>> change,
            String path) {
        Res res = create(me, vehicle, with(data(vehicle), change), null, false, key());
        assertThat(res.status()).as(path + " " + res.body()).isEqualTo(400);
        assertThat(res.code()).isEqualTo("INVALID_CUSTOMIZATION");
        assertThat(String.valueOf(res.details().get("path"))).startsWith(path);
        assertThat(res.details().get("reason")).isNotNull();
    }

    private static Map<String, Object> with(Map<String, Object> data, java.util.function.Consumer<Map<String, Object>> change) {
        change.accept(data);
        return data;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> decal0(Map<String, Object> data) {
        return (Map<String, Object>) ((List<Object>) data.get("decals")).get(0);
    }

    @SuppressWarnings("unchecked")
    private static void addDecal(Map<String, Object> data, Map<String, Object> decal) {
        ((List<Object>) data.get("decals")).add(decal);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> item(Res list, String asset) {
        return list.list("items").stream().map(row -> (Map<String, Object>) row)
                .filter(row -> asset.equals(row.get("assetId"))).findFirst().orElseThrow();
    }

    private String savedGlbVehicle(Player owner) {
        PropertyFixtures.garage(jdbc, owner.id()); // 기본 차 + 생성 차 두 대: 차고 슬롯
        String jobId = new GenerationFixtures(api, jdbc).succeededJob(owner.session());
        Res saved = fx().call(owner, "POST", "/api/v1/generation-jobs/" + jobId + "/save", null, key());
        assertThat(saved.status()).as(saved.body().toString()).isEqualTo(201);
        return (String) saved.body().get("assetId");
    }

    private byte[] storedBytes(String fileId) {
        String key = jdbc.queryForObject("SELECT storage_key FROM uploaded_files WHERE id = ?::uuid", String.class, fileId);
        return storage.read(key, 8 * 1024 * 1024);
    }

    @SuppressWarnings("unchecked")
    private String pendingUpload(Player me) {
        byte[] png = CustomizationFixtures.png(20, 20, true);
        Res presign = api.send("POST", "/api/v1/uploads/presign", Map.of("mimeType", "image/png",
                "sizeBytes", png.length, "checksum", ApiClient.sha256(png)), me.session());
        return (String) presign.body().get("fileId");
    }

    /** PNG IEND 앞에 tEXt 청크를 끼운다 (metadata 제거 확인용). */
    private static byte[] withTextChunk(byte[] png) throws Exception {
        byte[] text = "Comment\0secret-comment".getBytes(java.nio.charset.StandardCharsets.ISO_8859_1);
        java.io.ByteArrayOutputStream chunk = new java.io.ByteArrayOutputStream();
        java.io.DataOutputStream out = new java.io.DataOutputStream(chunk);
        out.writeInt(text.length);
        byte[] typeAndData = new byte[4 + text.length];
        System.arraycopy("tEXt".getBytes(java.nio.charset.StandardCharsets.US_ASCII), 0, typeAndData, 0, 4);
        System.arraycopy(text, 0, typeAndData, 4, text.length);
        out.write(typeAndData);
        java.util.zip.CRC32 crc = new java.util.zip.CRC32();
        crc.update(typeAndData);
        out.writeInt((int) crc.getValue());
        int iend = png.length - 12;
        java.io.ByteArrayOutputStream all = new java.io.ByteArrayOutputStream();
        all.write(png, 0, iend);
        all.write(chunk.toByteArray());
        all.write(png, iend, 12);
        byte[] result = all.toByteArray();
        assertThat(new String(result, java.nio.charset.StandardCharsets.ISO_8859_1)).contains("secret-comment");
        return result;
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }
}
