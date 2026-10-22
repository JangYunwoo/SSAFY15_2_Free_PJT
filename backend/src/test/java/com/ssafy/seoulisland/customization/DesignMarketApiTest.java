package com.ssafy.seoulisland.customization;

import static com.ssafy.seoulisland.support.CustomizationFixtures.data;
import static com.ssafy.seoulisland.support.CustomizationFixtures.key;
import static com.ssafy.seoulisland.support.CustomizationFixtures.uploadDecal;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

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
 * 12단계: 디자인 사용권 거래. 지켜야 할 것: 차 소유권은 안 움직인다, 산 디자인은 판 뒤 원본이 바뀌어도 그대로다,
 * 판매를 멈춰도 사용권은 남는다, 산 디자인은 다시 팔 수 없다, 두 번 결제되지 않는다(같은 키 · 다른 키 · 동시),
 * 대금 · 수수료는 한 트랜잭션 원장으로 맞는다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class DesignMarketApiTest {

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

    @Test
    @DisplayName("디자인을 팔고 사서 내 차에 쓴다: 판 사람은 그대로 가지고, 원본을 고쳐도 산 디자인은 그대로, 판매를 멈춰도 사용권은 남는다")
    void 판매_구매_적용() {
        Player seller = fx().newPlayer();
        Player buyer = fx().newPlayer();
        Player second = fx().newPlayer();
        String sellerCar = fx().baseVehicle(seller);
        String buyerCar = fx().baseVehicle(buyer);
        coins(buyer, 1000);
        coins(second, 1000);
        String preset = preset(seller, sellerCar, "빨간 줄무늬");

        Res listed = fx().call(seller, "POST", "/api/v1/design-listings", Map.of("customizationId", preset, "price", 200), key());
        assertThat(listed.status()).as(listed.body().toString()).isEqualTo(201);
        String listing = (String) listed.body().get("listingId");
        assertThat(listed.body().get("mine")).isEqualTo(true);
        assertThat(listed.list("compatibleBodyClasses")).as("사기 전에 맞는 차종이 보인다").contains("OPEN");

        Map<String, Object> seen = find(fx().get(buyer, "/api/v1/design-listings"), listing);
        assertThat(seen).containsEntry("mine", false).containsEntry("licensed", false).containsEntry("price", 200);

        String k = key();
        Res bought = fx().call(buyer, "POST", "/api/v1/design-listings/" + listing + "/purchase", null, k);
        assertThat(bought.status()).as(bought.body().toString()).isEqualTo(201);
        assertThat(bought.body().get("coinBalance")).isEqualTo(800);
        assertThat(fx().call(buyer, "POST", "/api/v1/design-listings/" + listing + "/purchase", null, k).body())
                .as("같은 키 재시도는 처음 응답 그대로").isEqualTo(bought.body());
        Res twice = fx().call(buyer, "POST", "/api/v1/design-listings/" + listing + "/purchase", null, key());
        assertThat(twice.code()).isEqualTo("DESIGN_ALREADY_LICENSED");
        assertThat(balance(buyer)).isEqualTo(800);
        long fee = 200 * 500 / 10000;
        assertThat(balance(seller)).isEqualTo(200 - fee);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE reason_type LIKE 'DESIGN_LICENSE_%' AND reason_id = ?::uuid",
                (String) bought.body().get("licenseId"))).isEqualTo(2);
        assertThat(count("SELECT count(*) FROM owned_assets WHERE id = ?::uuid AND owner_player_id = ?::uuid", sellerCar, seller.id()))
                .as("차 소유권은 안 움직인다").isEqualTo(1);

        // 여러 사람에게 판다
        assertThat(fx().call(second, "POST", "/api/v1/design-listings/" + listing + "/purchase", null, key()).status()).isEqualTo(201);

        // 판 사람이 원본을 고친다 → 산 디자인은 산 때 그대로
        Res current = fx().get(seller, "/api/v1/customizations/" + preset);
        Map<String, Object> changed = new LinkedHashMap<>(data(sellerCar));
        changed.put("bodyColor", "#00AA44");
        assertThat(fx().call(seller, "PATCH", "/api/v1/customizations/" + preset,
                Map.of("version", current.body().get("version"), "data", changed), null).status()).isEqualTo(200);
        // 판매를 멈춘다 → 사용권은 그대로
        assertThat(fx().call(buyer, "DELETE", "/api/v1/design-listings/" + listing, null, null).code()).isEqualTo("NOT_OWNER");
        assertThat(fx().call(seller, "DELETE", "/api/v1/design-listings/" + listing, null, null).body().get("status")).isEqualTo("STOPPED");
        assertThat(fx().call(third(), "POST", "/api/v1/design-listings/" + listing + "/purchase", null, key()).code())
                .isEqualTo("DESIGN_NOT_FOR_SALE");

        Map<String, Object> license = fx().get(buyer, "/api/v1/me/design-licenses").list("items").stream()
                .map(o -> asMap(o)).findFirst().orElseThrow();
        assertThat(license.get("onSale")).isEqualTo(false);
        assertThat(asMap(license.get("data")).get("bodyColor")).isEqualTo("#C61E32");

        // 내 차에 쓴다 → 내 차 preset · 장착 · 원본 판매자 차 id 는 남지 않는다
        String lk = key();
        Res applied = fx().call(buyer, "POST", "/api/v1/design-licenses/" + license.get("licenseId") + "/apply",
                Map.of("vehicleAssetId", buyerCar, "activate", true), lk);
        assertThat(applied.status()).as(applied.body().toString()).isEqualTo(201);
        assertThat(applied.body().get("active")).isEqualTo(true);
        assertThat(applied.child("data")).containsEntry("vehicleAssetId", buyerCar).containsEntry("bodyColor", "#C61E32");
        String mine = (String) applied.body().get("customizationId");

        // 다시 팔 수 없다 (복사본도)
        assertThat(fx().call(buyer, "POST", "/api/v1/design-listings", Map.of("customizationId", mine, "price", 50), key()).code())
                .isEqualTo("DESIGN_NOT_SELLABLE");
        Res copy = fx().call(buyer, "POST", "/api/v1/customizations/" + mine + "/clone", Map.of(), key());
        assertThat(fx().call(buyer, "POST", "/api/v1/design-listings",
                Map.of("customizationId", copy.body().get("customizationId"), "price", 50), key()).code()).isEqualTo("DESIGN_NOT_SELLABLE");
        // 남의 사용권은 쓸 수 없다
        assertThat(fx().call(seller, "POST", "/api/v1/design-licenses/" + license.get("licenseId") + "/apply",
                Map.of("vehicleAssetId", sellerCar), key()).status()).isEqualTo(404);
    }

    @Test
    @DisplayName("거절: 내 디자인 사기 · 코인 부족(아무것도 안 남음) · 직접 올린 스티커 디자인 · 같은 디자인 두 번 올리기")
    void 거절() {
        Player seller = fx().newPlayer();
        Player poor = fx().newPlayer();
        String car = fx().baseVehicle(seller);
        coins(seller, 1000);
        String preset = preset(seller, car, "별");
        Res listed = fx().call(seller, "POST", "/api/v1/design-listings", Map.of("customizationId", preset, "price", 300), key());
        String listing = (String) listed.body().get("listingId");
        assertThat(fx().call(seller, "POST", "/api/v1/design-listings", Map.of("customizationId", preset, "price", 300), key()).code())
                .isEqualTo("DESIGN_ALREADY_LISTED");
        assertThat(fx().call(seller, "POST", "/api/v1/design-listings/" + listing + "/purchase", null, key()).code())
                .isEqualTo("SELF_PURCHASE_NOT_ALLOWED");
        coins(poor, 10);
        Res broke = fx().call(poor, "POST", "/api/v1/design-listings/" + listing + "/purchase", null, key());
        assertThat(broke.status()).isEqualTo(422);
        assertThat(broke.code()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(balance(poor)).isEqualTo(10);
        assertThat(count("SELECT count(*) FROM design_licenses WHERE buyer_player_id = ?::uuid", poor.id())).isZero();
        assertThat(fx().call(seller, "POST", "/api/v1/design-listings", Map.of("customizationId", preset, "price", 0), key()).code())
                .isEqualTo("INVALID_REQUEST");

        String fileId = (String) fx().decal(seller, CustomizationFixtures.png(64, 64, true), "image/png").body().get("fileId");
        Map<String, Object> withUpload = new LinkedHashMap<>(data(car));
        List<Object> decals = new ArrayList<>();
        decals.add(uploadDecal(fileId));
        withUpload.put("decals", decals);
        Res up = fx().call(seller, "POST", "/api/v1/customizations", Map.of("vehicleAssetId", car, "name", "사진", "data", withUpload), key());
        assertThat(up.status()).as(up.body().toString()).isEqualTo(201);
        assertThat(fx().call(seller, "POST", "/api/v1/design-listings",
                Map.of("customizationId", up.body().get("customizationId"), "price", 10), key()).code()).isEqualTo("DESIGN_NOT_SELLABLE");
    }

    @Test
    @DisplayName("동시에 사도 한 번만 결제된다: 같은 사람이 다른 키로 동시에 8번 → 201 하나, 사용권 하나, 차감 한 번")
    void 동시_구매() throws Exception {
        Player seller = fx().newPlayer();
        Player buyer = fx().newPlayer();
        String car = fx().baseVehicle(seller);
        coins(buyer, 1000);
        String preset = preset(seller, car, "동시");
        String listing = (String) fx().call(seller, "POST", "/api/v1/design-listings",
                Map.of("customizationId", preset, "price", 100), key()).body().get("listingId");

        int n = 8;
        CountDownLatch go = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(n);
        try {
            List<Future<Res>> results = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                Callable<Res> call = () -> {
                    go.await();
                    return fx().call(buyer, "POST", "/api/v1/design-listings/" + listing + "/purchase", null, key());
                };
                results.add(pool.submit(call));
            }
            go.countDown();
            int ok = 0;
            for (Future<Res> f : results) {
                Res r = f.get();
                if (r.status() == 201) {
                    ok++;
                } else {
                    assertThat(r.code()).isEqualTo("DESIGN_ALREADY_LICENSED");
                }
            }
            assertThat(ok).isEqualTo(1);
        } finally {
            pool.shutdownNow();
        }
        assertThat(count("SELECT count(*) FROM design_licenses WHERE buyer_player_id = ?::uuid", buyer.id())).isEqualTo(1);
        assertThat(balance(buyer)).isEqualTo(900);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id = ?::uuid AND reason_type = 'DESIGN_LICENSE_BUY'",
                buyer.id())).isEqualTo(1);
    }

    // --- 도움 ----------------------------------------------------------------

    private Player third() {
        Player p = fx().newPlayer();
        coins(p, 1000);
        return p;
    }

    private String preset(Player p, String car, String name) {
        Res res = fx().call(p, "POST", "/api/v1/customizations", Map.of("vehicleAssetId", car, "name", name, "data", data(car)), key());
        assertThat(res.status()).as(res.body().toString()).isEqualTo(201);
        return (String) res.body().get("customizationId");
    }

    private void coins(Player p, long amount) {
        jdbc.update("UPDATE players SET coin_balance = ? WHERE id = ?::uuid", amount, p.id());
    }

    private long balance(Player p) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?::uuid", Long.class, p.id());
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }

    private static Map<String, Object> find(Res list, String listingId) {
        return list.list("items").stream().map(DesignMarketApiTest::asMap)
                .filter(m -> listingId.equals(m.get("listingId"))).findFirst().orElseThrow();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> asMap(Object o) {
        return (Map<String, Object>) o;
    }
}
