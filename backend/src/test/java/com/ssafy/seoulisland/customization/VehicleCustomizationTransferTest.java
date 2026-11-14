package com.ssafy.seoulisland.customization;

import static com.ssafy.seoulisland.support.CustomizationFixtures.data;
import static com.ssafy.seoulisland.support.CustomizationFixtures.key;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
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
import com.ssafy.seoulisland.support.GenerationFixtures;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 차량 복제 판매와 private 꾸미기.
 *
 * <p>판매 가능한 생성 차를
 * DB 로 절차형으로 표시해 "꾸밀 수 있는 차가 복제 판매되는" 경우를 만든다. 그 밖의 흐름은 실제 API 다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class VehicleCustomizationTransferTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    private ApiClient api;
    private CustomizationFixtures fx;

    private CustomizationFixtures fx() {
        if (fx == null) {
            api = new ApiClient(port);
            fx = new CustomizationFixtures(api, jdbc);
        }
        return fx;
    }

    private record Trader(CustomizationFixtures.Player player, String csrfHeader, String csrfToken) {
    }

    @Test
    @DisplayName("복제 차는 구매자 기본 preset·GLB 를 받고, 판매자 원본 preset·decal 은 유지되며 공유되지 않는다")
    void 판매자_꾸미기는_넘어가지_않는다() {
        Trader seller = trader(0);
        Trader buyer = trader(1000);
        String asset = savedGlbVehicle(seller);
        jdbc.update("UPDATE vehicle_instances SET appearance_kind = 'PROCEDURAL' WHERE owned_asset_id = ?::uuid", asset);

        // 판매자: 기본 preset + decal 을 쓴 preset + cache
        Res opened = fx().get(seller.player(), "/api/v1/vehicles/" + asset + "/customizations");
        assertThat(opened.list("items")).hasSize(1);
        String derivative = (String) fx().decal(seller.player(), CustomizationFixtures.png(48, 24, true), "image/png")
                .body().get("fileId");
        Map<String, Object> withDecal = data(asset);
        @SuppressWarnings("unchecked")
        List<Object> decals = (List<Object>) withDecal.get("decals");
        decals.add(CustomizationFixtures.uploadDecal(derivative));
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("vehicleAssetId", asset);
        body.put("name", "판매자 비밀");
        body.put("data", withDecal);
        body.put("activate", true);
        Res secret = fx().call(seller.player(), "POST", "/api/v1/customizations", body, key());
        assertThat(secret.status()).as(secret.body().toString()).isEqualTo(201);
        String secretId = (String) secret.body().get("customizationId");
        String decalUrl = (String) ((Map<?, ?>) secret.list("decalFiles").get(0)).get("url");
        String cacheFile = fx().upload(seller.player(), CustomizationFixtures.shared("templates/seoul-car/v1/body-mask.png"),
                "image/png");
        assertThat(fx().call(seller.player(), "PUT", "/api/v1/customizations/" + secretId + "/artifacts/left",
                Map.of("version", 1, "fileId", cacheFile,
                        "rawRgbaSha256", "577193f56a9303ca0c4d22961a6975e272906f1be6b9b6d6bbd4d859f83b7053"), null)
                .status()).isEqualTo(200);
        List<String> sellerPresets = jdbc.queryForList(
                "SELECT id::text FROM vehicle_customizations WHERE vehicle_asset_id = ?::uuid", String.class, asset);
        assertThat(sellerPresets).hasSize(2);

        // 거래
        Res listed = write(seller, "POST", "/api/v1/market/vehicle-listings", Map.of("vehicleAssetId", asset, "price", 100),
                key(), null);
        assertThat(listed.status()).as(listed.body().toString()).isEqualTo(201);
        Res bought = write(buyer, "POST", "/api/v1/market/vehicle-listings/" + listed.body().get("id") + "/purchase", null,
                key(), "\"1\"");
        assertThat(bought.status()).as(bought.body().toString()).isEqualTo(201);

        // 구매자는 독립된 복제 차와 GLB 를 받고, 판매자 원본은 유지된다.
        String purchased = (String) bought.body().get("vehicleAssetId");
        assertThat(purchased).isNotNull().isNotEqualTo(asset);
        assertThat(bought.body().get("sourceVehicleAssetId")).isEqualTo(asset);
        assertThat(jdbc.queryForObject("SELECT owner_player_id::text FROM owned_assets WHERE id = ?::uuid", String.class,
                purchased)).isEqualTo(buyer.player().id());
        assertThat(jdbc.queryForObject("SELECT owner_player_id::text FROM owned_assets WHERE id = ?::uuid", String.class,
                asset)).isEqualTo(seller.player().id());
        String world = jdbc.queryForObject("SELECT id::text FROM worlds WHERE code='seoul-island'", String.class);
        assertThat(api.send("PUT", "/api/v1/me/worlds/" + world + "/active-vehicle", Map.of("vehicleAssetId", purchased),
                buyer.player().session()).status()).isEqualTo(200);
        Res driving = fx().get(buyer.player(), "/api/v1/me/worlds/" + world + "/active-vehicle");
        assertThat(driving.body().get("glbUrl")).isNotNull();

        // 구매자: 자기 기본 preset 하나만, 판매자 것은 없음
        Res list = fx().get(buyer.player(), "/api/v1/vehicles/" + purchased + "/customizations");
        assertThat(list.status()).isEqualTo(200);
        assertThat(list.list("items")).hasSize(1);
        @SuppressWarnings("unchecked")
        Map<String, Object> mine = (Map<String, Object>) list.list("items").get(0);
        assertThat(sellerPresets).doesNotContain((String) mine.get("customizationId"));
        assertThat(mine.get("active")).isEqualTo(true);
        assertThat((List<?>) mine.get("decalFiles")).isEmpty();
        assertThat(((Map<?, ?>) mine.get("data")).get("bodyColor")).isEqualTo("#FF8FA3");
        // 목록을 처음 열 때 복제 차의 기본 preset 이 생성·장착된다.
        driving = fx().get(buyer.player(), "/api/v1/me/worlds/" + world + "/active-vehicle");
        assertThat(driving.child("activeCustomization").get("customizationId")).isEqualTo(mine.get("customizationId"));
        String everything = list.body().toString() + driving.body();
        assertThat(everything).doesNotContain(derivative).doesNotContain(decalUrl.substring(0, decalUrl.indexOf('?')))
                .doesNotContain("판매자 비밀");
        for (String id : sellerPresets) {
            assertThat(fx().get(buyer.player(), "/api/v1/customizations/" + id).status()).isEqualTo(404);
            assertThat(fx().get(seller.player(), "/api/v1/customizations/" + id).status()).isEqualTo(200);
        }
        assertThat(jdbc.queryForObject("SELECT owner_player_id::text FROM vehicle_customizations WHERE vehicle_asset_id = ?::uuid",
                String.class, purchased)).isEqualTo(buyer.player().id());
        assertThat(jdbc.queryForList("SELECT id::text FROM vehicle_customizations WHERE vehicle_asset_id = ?::uuid",
                String.class, asset)).containsExactlyInAnyOrderElementsOf(sellerPresets);

        // 구매자는 판매자 derivative 를 참조할 수 없고, 판매자가 쓰는 파일은 만료되지 않는다.
        Map<String, Object> steal = data(purchased);
        @SuppressWarnings("unchecked")
        List<Object> stolen = (List<Object>) steal.get("decals");
        stolen.add(CustomizationFixtures.uploadDecal(derivative));
        Res theft = fx().call(buyer.player(), "POST", "/api/v1/customizations",
                Map.of("vehicleAssetId", purchased, "data", steal), key());
        assertThat(theft.code()).isEqualTo("FILE_NOT_OWNED");
        assertThat(jdbc.queryForObject("SELECT expires_at IS NOT NULL FROM uploaded_files WHERE id = ?::uuid",
                Boolean.class, derivative)).isFalse();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM uploaded_files WHERE purpose = 'CUSTOMIZATION_PREVIEW'"
                + " AND uploader_player_id = ?::uuid AND expires_at IS NULL", Integer.class, seller.player().id()))
                .as("판매자 cache 는 원본에서 계속 사용한다").isPositive();
    }

    @Test
    @DisplayName("GLB 차 거래는 전과 같고 꾸미기 행이 생기지 않는다")
    void GLB_거래() {
        Trader seller = trader(0);
        Trader buyer = trader(1000);
        String asset = savedGlbVehicle(seller);
        Res listed = write(seller, "POST", "/api/v1/market/vehicle-listings", Map.of("vehicleAssetId", asset, "price", 100),
                key(), null);
        Res bought = write(buyer, "POST", "/api/v1/market/vehicle-listings/" + listed.body().get("id") + "/purchase", null,
                key(), "\"1\"");
        assertThat(bought.status()).isEqualTo(201);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM vehicle_customizations WHERE vehicle_asset_id = ?::uuid",
                Integer.class, asset)).isZero();
        String purchased = (String) bought.body().get("vehicleAssetId");
        assertThat(purchased).isNotNull().isNotEqualTo(asset);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM vehicle_customizations WHERE vehicle_asset_id = ?::uuid",
                Integer.class, purchased)).isZero();
        assertThat(fx().get(buyer.player(), "/api/v1/vehicles/" + purchased + "/customizations").code())
                .isEqualTo("INCOMPATIBLE_TEMPLATE");
    }

    // --- 도움 -----------------------------------------------------------------

    private Trader trader(long coins) {
        CustomizationFixtures.Player player = fx().newPlayer();
        jdbc.update("UPDATE players SET coin_balance = ? WHERE id = ?::uuid", coins, player.id());
        Res csrf = api.send("GET", "/api/v1/auth/csrf", null, player.session());
        return new Trader(player, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
    }

    private Res write(Trader trader, String method, String path, Object body, String idempotencyKey, String ifMatch) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Cookie", trader.player().session());
        headers.put(trader.csrfHeader(), trader.csrfToken());
        headers.put("Idempotency-Key", idempotencyKey);
        if (ifMatch != null) {
            headers.put("If-Match", ifMatch);
        }
        return api.sendWithHeaders(method, path, body, headers);
    }

    private String savedGlbVehicle(Trader owner) {
        // 생성 GLB 차 + 기준 차 = 차 두 대: 보유 한도(기본 1)를 넘으니 차고 슬롯을 준다
        com.ssafy.seoulisland.support.PropertyFixtures.garage(jdbc, owner.player().id());
        String jobId = new GenerationFixtures(api, jdbc).succeededJob(owner.player().session());
        Res saved = fx().call(owner.player(), "POST", "/api/v1/generation-jobs/" + jobId + "/save", null, key());
        assertThat(saved.status()).as(saved.body().toString()).isEqualTo(201);
        return (String) saved.body().get("assetId");
    }
}
