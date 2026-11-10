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
import java.util.concurrent.ThreadLocalRandom;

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

import tools.jackson.databind.json.JsonMapper;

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

    @Autowired com.ssafy.seoulisland.identity.auth.AccountWithdrawalService withdrawals;

    @Test
    @SuppressWarnings("unchecked")
    void unlisted_design_of_deleted_creator_cannot_be_recreated_for_sale() {
        Player seller=fx().newPlayer(),other=fx().newPlayer();
        String car=fx().baseVehicle(seller),otherCar=fx().baseVehicle(other);
        String preset=preset(seller,car,"미판매 보관");
        String original=jdbc.queryForObject("SELECT data_json::text FROM vehicle_customizations WHERE id=?::uuid",String.class,preset);
        java.util.UUID player=java.util.UUID.fromString(seller.id());
        java.util.UUID account=jdbc.queryForObject("SELECT account_id FROM players WHERE id=?",java.util.UUID.class,player);
        withdrawals.withdraw(new com.ssafy.seoulisland.identity.auth.PlayerPrincipal(account,player,"test"),"DELETE","testpassword1");
        Map<String,Object> copied=JsonMapper.builder().build().readValue(original,Map.class);
        copied.put("vehicleAssetId",otherCar);
        String otherPreset=preset(other,otherCar,"복사 시도",copied);
        Res res=fx().call(other,"POST","/api/v1/design-listings",Map.of("customizationId",otherPreset,"price",100),key());
        assertThat(res.code()).isEqualTo("DESIGN_NOT_SELLABLE");
    }

    @Test
    void deleted_creator_design_is_held_by_server_and_buyers_cannot_resell_it() {
        Player seller=fx().newPlayer(), buyer=fx().newPlayer(), later=fx().newPlayer();
        coins(buyer,1000); coins(later,1000);
        String car=fx().baseVehicle(seller), buyerCar=fx().baseVehicle(buyer);
        String preset=preset(seller,car,"탈퇴 보관");
        String listing=list(seller,preset,100);
        Res bought=fx().call(buyer,"POST","/api/v1/design-listings/"+listing+"/purchase",null,key());
        assertThat(bought.status()).isEqualTo(201);
        String license=(String)bought.body().get("licenseId");
        String snapshot=jdbc.queryForObject("SELECT snapshot_id::text FROM design_listings WHERE id=?::uuid",String.class,listing);
        String original=jdbc.queryForObject("SELECT data_json::text FROM vehicle_customization_snapshots WHERE id=?::uuid",String.class,snapshot);
        java.util.UUID sellerId=java.util.UUID.fromString(seller.id());
        java.util.UUID account=jdbc.queryForObject("SELECT account_id FROM players WHERE id=?",java.util.UUID.class,sellerId);
        withdrawals.withdraw(new com.ssafy.seoulisland.identity.auth.PlayerPrincipal(account,sellerId,"test"),"DELETE","testpassword1");
        String custodian=jdbc.queryForObject("SELECT player_id::text FROM server_design_custodian",String.class);
        assertThat(jdbc.queryForObject("SELECT seller_player_id::text FROM design_listings WHERE id=?::uuid",String.class,listing)).isEqualTo(custodian);
        assertThat(jdbc.queryForObject("SELECT data_json::text FROM vehicle_customization_snapshots WHERE id=?::uuid",String.class,snapshot)).isEqualTo(original);
        assertThat(count("SELECT count(*) FROM retired_design_custody WHERE resource_id=?::uuid AND original_player_id=?::uuid",snapshot,seller.id())).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM design_licenses WHERE id=?::uuid AND seller_player_id=?::uuid",license,seller.id())).isEqualTo(1);
        long before=jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?::uuid",Long.class,custodian);
        assertThat(fx().call(later,"POST","/api/v1/design-listings/"+listing+"/purchase",null,key()).status()).isEqualTo(201);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?::uuid",Long.class,custodian)).isEqualTo(before+95);
        Res applied=fx().call(buyer,"POST","/api/v1/design-licenses/"+license+"/apply",Map.of("vehicleAssetId",buyerCar,"activate",true),key());
        assertThat(applied.status()).as(applied.body().toString()).isEqualTo(201);
        String own=(String)applied.body().get("customizationId");
        assertThat(fx().call(buyer,"POST","/api/v1/design-listings",Map.of("customizationId",own,"price",100),key()).code()).isEqualTo("DESIGN_NOT_SELLABLE");
        Res clone=fx().call(buyer,"POST","/api/v1/customizations/"+own+"/clone",Map.of(),key());
        assertThat(fx().call(buyer,"POST","/api/v1/design-listings",Map.of("customizationId",clone.body().get("customizationId"),"price",100),key()).code()).isEqualTo("DESIGN_NOT_SELLABLE");
        Map<String,Object> copied=new LinkedHashMap<>(applied.child("data"));
        String recreated=preset(buyer,buyerCar,"새로 저장",copied);
        assertThat(fx().call(buyer,"POST","/api/v1/design-listings",Map.of("customizationId",recreated,"price",100),key()).code()).isEqualTo("DESIGN_NOT_SELLABLE");
        java.util.UUID buyerId=java.util.UUID.fromString(buyer.id());
        java.util.UUID buyerAccount=jdbc.queryForObject("SELECT account_id FROM players WHERE id=?",java.util.UUID.class,buyerId);
        jdbc.update("UPDATE design_listings SET design_sha256=NULL WHERE id=?::uuid",listing); // legacy listing fingerprints may not be filled yet
        withdrawals.withdraw(new com.ssafy.seoulisland.identity.auth.PlayerPrincipal(buyerAccount,buyerId,"test"),"DELETE","testpassword1");
        assertThat(count("SELECT count(*) FROM retired_design_custody WHERE resource_kind='CUSTOMIZATION' AND original_player_id=? AND design_sha256=(SELECT design_sha256 FROM retired_design_custody WHERE resource_kind='CUSTOMIZATION' AND resource_id=?::uuid)",buyerId,snapshot))
                .as("purchased designs do not become the deleting buyer's originals").isZero();
    }

    @Test
    void outstanding_debt_blocks_design_purchase_until_repaid() {
        Player seller = fx().newPlayer(), buyer = fx().newPlayer();
        coins(buyer,1000);
        String preset = preset(seller,fx().baseVehicle(seller),"대출 제한");
        String listing = (String) fx().call(seller,"POST","/api/v1/design-listings",Map.of("customizationId",preset,"price",100),key()).body().get("listingId");
        var db=org.springframework.jdbc.core.simple.JdbcClient.create(jdbc);
        var loan=com.ssafy.seoulisland.support.LoanFixtures.active(db,java.util.UUID.fromString(buyer.id()),10,0);
        String k=key();
        Res blocked=fx().call(buyer,"POST","/api/v1/design-listings/"+listing+"/purchase",null,k);
        assertThat(blocked.status()).isEqualTo(409);
        assertThat(blocked.code()).isEqualTo("OUTSTANDING_LOAN");
        assertThat(balance(buyer)).isEqualTo(1000);
        assertThat(balance(seller)).isZero();
        assertThat(count("SELECT count(*) FROM design_licenses WHERE listing_id=?::uuid",listing)).isZero();
        assertThat(fx().call(buyer,"POST","/api/v1/loans/"+loan+"/repayments",Map.of("amount",10),key()).status()).isEqualTo(201);
        Res bought=fx().call(buyer,"POST","/api/v1/design-listings/"+listing+"/purchase",null,k);
        assertThat(bought.status()).as(bought.body().toString()).isEqualTo(201);
        com.ssafy.seoulisland.support.LoanFixtures.active(db,java.util.UUID.fromString(buyer.id()),10,0);
        assertThat(fx().call(buyer,"POST","/api/v1/design-listings/"+listing+"/purchase",null,k).body()).isEqualTo(bought.body());
        assertThat(balance(buyer)).isEqualTo(890);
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

    @Test
    @DisplayName("목록의 전체 데이터는 판 사람 · 산 사람만 본다: 다른 사람은 색 · 마감 미리보기만 (그대로 저장해 공짜로 쓰지 못하게)")
    void 목록_데이터_가림() {
        Player seller = fx().newPlayer();
        Player buyer = third();
        Player outsider = fx().newPlayer();
        String car = fx().baseVehicle(seller);
        String color = randomColor();
        String listing = list(seller, preset(seller, car, "가림", design(car, color)), 100);

        Map<String, Object> seen = find(fx().get(outsider, "/api/v1/design-listings"), listing);
        assertThat(seen).doesNotContainKey("data");
        assertThat(asMap(seen.get("preview"))).containsEntry("bodyColor", "#C61E32").containsEntry("secondaryColor", color)
                .containsEntry("finish", "glossy").doesNotContainKey("decals");
        assertThat(asMap(find(fx().get(seller, "/api/v1/design-listings"), listing).get("data"))).containsKey("decals");

        assertThat(fx().call(buyer, "POST", "/api/v1/design-listings/" + listing + "/purchase", null, key()).status()).isEqualTo(201);
        Map<String, Object> licensed = find(fx().get(buyer, "/api/v1/design-listings"), listing);
        assertThat(licensed.get("licensed")).isEqualTo(true);
        assertThat(asMap(licensed.get("data"))).containsEntry("secondaryColor", color).containsKey("decals");
        assertThat(find(fx().get(outsider, "/api/v1/design-listings"), listing)).as("산 뒤에도 남에게는 그대로 가림").doesNotContainKey("data");
    }

    @Test
    @DisplayName("산 디자인을 내 차로 옮겨 새로 저장해도 · 그 복사본을 남이 올려도 팔 수 없다. 새로 만든 디자인은 판다")
    void 복사본_재판매_거절() {
        Player seller = fx().newPlayer();
        Player buyer = third();
        Player other = fx().newPlayer();
        String sellerCar = fx().baseVehicle(seller);
        String buyerCar = fx().baseVehicle(buyer);
        String otherCar = fx().baseVehicle(other);
        String color = randomColor();
        String listing = list(seller, preset(seller, sellerCar, "원본", design(sellerCar, color)), 100);
        assertThat(fx().call(buyer, "POST", "/api/v1/design-listings/" + listing + "/purchase", null, key()).status()).isEqualTo(201);

        // 산 사람: 사용권 데이터를 내 차 id 로 바꿔 새 preset 으로 저장 (license_id 가 안 달린다). 출처를 바꾸고 스티커를 아주 조금 옮겨도
        Map<String, Object> copied = new LinkedHashMap<>(asMap(fx().get(buyer, "/api/v1/me/design-licenses").list("items").stream()
                .map(DesignMarketApiTest::asMap).findFirst().orElseThrow().get("data")));
        copied.put("vehicleAssetId", buyerCar);
        copied.put("source", "mixed");
        List<Object> decals = new ArrayList<>();
        for (Object o : (List<?>) copied.get("decals")) {
            Map<String, Object> decal = new LinkedHashMap<>(asMap(o));
            decal.put("x", ((Number) decal.get("x")).doubleValue() + 0.001);
            decals.add(decal);
        }
        copied.put("decals", decals);
        String copy = preset(buyer, buyerCar, "내 것인 척", copied);
        Res resell = fx().call(buyer, "POST", "/api/v1/design-listings", Map.of("customizationId", copy, "price", 50), key());
        assertThat(resell.code()).as(resell.body().toString()).isEqualTo("DESIGN_NOT_SELLABLE");

        // 산 사람이 건네준 똑같은 디자인을 다른 사람이 올린다 → 판매 중이라 거절, 판매를 멈춰도 팔린 디자인이라 거절
        String handed = preset(other, otherCar, "받은 것", design(otherCar, color));
        assertThat(fx().call(other, "POST", "/api/v1/design-listings", Map.of("customizationId", handed, "price", 50), key()).code())
                .isEqualTo("DESIGN_NOT_SELLABLE");
        assertThat(fx().call(seller, "DELETE", "/api/v1/design-listings/" + listing, null, null).body().get("status")).isEqualTo("STOPPED");
        assertThat(fx().call(other, "POST", "/api/v1/design-listings", Map.of("customizationId", handed, "price", 50), key()).code())
                .isEqualTo("DESIGN_NOT_SELLABLE");
        assertThat(count("SELECT count(*) FROM design_listings WHERE seller_player_id IN (?::uuid, ?::uuid)", buyer.id(), other.id()))
                .isZero();

        // 새로 만든 디자인은 판다 (산 사람도, 다른 사람도). 판 사람은 같은 디자인을 다시 올릴 수 있다
        list(other, preset(other, otherCar, "새 디자인", design(otherCar, randomColor())), 50);
        list(buyer, preset(buyer, buyerCar, "내 디자인", design(buyerCar, randomColor())), 50);
        list(seller, preset(seller, sellerCar, "원본 다시", design(sellerCar, color)), 80);
    }

    @Test
    @DisplayName("디자인 지문은 차 id · 템플릿 · 출처와 상관없고, 색 · 마감 · 스티커가 바뀌면 달라진다")
    void 디자인_지문() {
        JsonMapper mapper = JsonMapper.builder().build();
        Map<String, Object> a = design("00000000-0000-0000-0000-000000000001", "#123456");
        Map<String, Object> b = design("00000000-0000-0000-0000-000000000002", "#123456");
        b.put("source", "image");
        b.put("templateVersion", 2);
        String fa = DesignMarketService.designSha256(mapper.valueToTree(a));
        assertThat(DesignMarketService.designSha256(mapper.valueToTree(b))).isEqualTo(fa);
        b.put("finish", "matte");
        assertThat(DesignMarketService.designSha256(mapper.valueToTree(b))).isNotEqualTo(fa);
        assertThat(DesignMarketService.designSha256(mapper.valueToTree(design("00000000-0000-0000-0000-000000000001", "#123457"))))
                .isNotEqualTo(fa);
    }

    // --- 도움 ----------------------------------------------------------------

    private Player third() {
        Player p = fx().newPlayer();
        coins(p, 1000);
        return p;
    }

    /** 테스트마다 다른 디자인 (똑같은 디자인은 남이 팔고 있으면 못 올리므로 보조색을 무작위로) */
    private String preset(Player p, String car, String name) {
        return preset(p, car, name, design(car, randomColor()));
    }

    private String preset(Player p, String car, String name, Map<String, Object> data) {
        Res res = fx().call(p, "POST", "/api/v1/customizations", Map.of("vehicleAssetId", car, "name", name, "data", data), key());
        assertThat(res.status()).as(res.body().toString()).isEqualTo(201);
        return (String) res.body().get("customizationId");
    }

    private String list(Player seller, String preset, long price) {
        Res listed = fx().call(seller, "POST", "/api/v1/design-listings", Map.of("customizationId", preset, "price", price), key());
        assertThat(listed.status()).as(listed.body().toString()).isEqualTo(201);
        return (String) listed.body().get("listingId");
    }

    private static Map<String, Object> design(String car, String secondaryColor) {
        Map<String, Object> d = new LinkedHashMap<>(data(car));
        d.put("secondaryColor", secondaryColor);
        return d;
    }

    private static String randomColor() {
        return String.format("#%06X", ThreadLocalRandom.current().nextInt(0x1000000));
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
