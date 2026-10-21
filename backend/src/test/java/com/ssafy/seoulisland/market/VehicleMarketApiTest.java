package com.ssafy.seoulisland.market;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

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
import com.ssafy.seoulisland.support.GenerationFixtures;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 생성 AI 차량 소유권 거래 (6/12).
 *
 * <p>차는 실제 경로(업로드 → 생성 작업 → worker 완료·검사 → 저장)로 만든다. 거래는 진짜 서버에
 * 세션 쿠키·CSRF·Idempotency-Key·If-Match 를 붙여 보낸다. 코인 지급과 일부 "자격 없는 차" 상태만
 * DB 로 만든다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class VehicleMarketApiTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    // --- 정상 흐름 ------------------------------------------------------------

    @Test
    @DisplayName("생성·저장한 차를 올리고 다른 주민이 사면 소유권·정산·활성 차량이 함께 옮겨진다")
    void 정상_등록_구매_소유권_이전() {
        Player seller = newPlayer(0), buyer = newPlayer(1000);
        String asset = savedVehicle(seller);
        assertThat(selectVehicle(seller, asset).status()).isEqualTo(200);

        Res mine = get(seller, "/api/v1/me/market/vehicles");
        assertThat(item(mine, asset).get("sellable")).isEqualTo(true);

        Res listed = listVehicle(seller, asset, 100, key());
        assertThat(listed.status()).as(listed.body().toString()).isEqualTo(201);
        String listing = (String) listed.body().get("id");
        assertThat(listed.body().get("status")).isEqualTo("ACTIVE");
        assertThat(listed.body().get("thumbnailUrl")).isNotNull();
        assertThat(listed.child("vehicleTemplate").get("code")).isEqualTo("seoul-car");

        Res browse = get(buyer, "/api/v1/market/vehicle-listings?size=100");
        assertThat(browse.list("items")).anySatisfy(row -> assertThat(((Map<?, ?>) row).get("id")).isEqualTo(listing));

        Res bought = buy(buyer, listing, "\"1\"", key());
        assertThat(bought.status()).as(bought.body().toString()).isEqualTo(201);
        assertThat(num(bought.body().get("paidCoins"))).isEqualTo(100);
        assertThat(num(bought.body().get("sellerEarnings"))).isEqualTo(95);
        assertThat(num(bought.body().get("platformFee"))).isEqualTo(5);
        assertThat(num(bought.body().get("coinBalance"))).isEqualTo(900);

        assertThat(balance(buyer)).isEqualTo(900);
        assertThat(balance(seller)).isEqualTo(95);
        assertThat(owner(asset)).isEqualTo(buyer.id());
        assertThat(count("SELECT count(*) FROM asset_transfers WHERE asset_id=?::uuid AND transfer_type='PURCHASE'"
                + " AND from_player_id=?::uuid AND to_player_id=?::uuid", asset, seller.id(), buyer.id())).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid AND leg_type='SELLER_CREDIT' AND amount=95",
                seller.id())).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM player_mail WHERE player_id=?::uuid AND kind='VEHICLE_SOLD' AND data->>'earnings'='95'",
                seller.id())).isEqualTo(1); // 📱 판 사람 메일함
        assertThat(get(buyer, "/api/v1/market/vehicle-listings/" + listing).body().get("status")).isEqualTo("SOLD");

        // 구매자: 내 차 목록에 보이고, 골라 타면 GLB 와 성능을 받는다.
        assertThat(assetIds(buyer)).contains(asset);
        assertThat(selectVehicle(buyer, asset).status()).isEqualTo(200);
        Res driving = get(buyer, "/api/v1/me/worlds/" + worldId() + "/active-vehicle");
        assertThat(driving.body().get("vehicleAssetId")).isEqualTo(asset);
        assertThat(driving.body().get("glbUrl")).isNotNull();
        assertThat(driving.child("vehicleTemplate").get("code")).isEqualTo("seoul-car");

        // 판매자: 목록에서 빠지고, 타던 차에서 내려졌고, 다시 고를 수도 없다.
        assertThat(assetIds(seller)).doesNotContain(asset);
        assertThat(get(seller, "/api/v1/me/worlds/" + worldId() + "/active-vehicle").body().get("vehicleAssetId")).isNull();
        assertThat(selectVehicle(seller, asset).status()).isEqualTo(404);
        assertThat(listVehicle(seller, asset, 100, key()).code()).isEqualTo("NOT_VEHICLE_OWNER");

        // 판매 완료 차량은 다시 살 수 없고, 새 소유자는 다시 올릴 수 있다.
        Player late = newPlayer(1000);
        Res again = buy(late, listing, "\"2\"", key());
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.code()).isEqualTo("LISTING_SOLD");
        assertThat(balance(late)).isEqualTo(1000);
        assertThat(listVehicle(buyer, asset, 300, key()).status()).isEqualTo(201);

        Player admin = newPlayer(0);
        jdbc.update("UPDATE accounts SET role='ADMIN' WHERE id=(SELECT account_id FROM players WHERE id=?::uuid)", admin.id());
        Res metrics = get(admin, "/api/v1/admin/market/vehicle-metrics");
        assertThat(num(metrics.body().get("trades"))).isPositive();
        assertThat(num(metrics.body().get("inconsistentTrades"))).isZero();
        assertThat(get(buyer, "/api/v1/admin/market/vehicle-metrics").status()).isEqualTo(403);
    }

    @Test
    @DisplayName("판매자는 가격을 바꾸고 판매를 취소할 수 있다. 바뀐 가격을 확인하지 않은 결제는 막힌다")
    void 가격_변경과_취소() {
        Player seller = newPlayer(0), buyer = newPlayer(1000);
        String asset = savedVehicle(seller);
        String listing = (String) listVehicle(seller, asset, 100, key()).body().get("id");
        assertThat(listVehicle(seller, asset, 100, key()).code()).isEqualTo("ALREADY_LISTED");

        assertThat(buy(buyer, listing, null, key()).status()).isEqualTo(428);
        Res repriced = write(seller, "PATCH", "/api/v1/market/vehicle-listings/" + listing, Map.of("price", 200), key(), "\"1\"");
        assertThat(repriced.status()).isEqualTo(200);
        assertThat(num(repriced.body().get("listingVersion"))).isEqualTo(2);
        Res stale = buy(buyer, listing, "\"1\"", key());
        assertThat(stale.status()).isEqualTo(412);
        assertThat(stale.code()).isEqualTo("PRICE_CHANGED");

        Res cancelled = write(seller, "DELETE", "/api/v1/market/vehicle-listings/" + listing, null, key(), "\"2\"");
        assertThat(cancelled.status()).isEqualTo(200);
        assertThat(cancelled.body().get("status")).isEqualTo("CANCELLED");
        assertThat(buy(buyer, listing, "\"3\"", key()).code()).isEqualTo("LISTING_NOT_ACTIVE");
        assertThat(balance(buyer)).isEqualTo(1000);
        assertThat(owner(asset)).isEqualTo(seller.id());
        // 취소한 글은 판매자만 본다.
        assertThat(get(buyer, "/api/v1/market/vehicle-listings/" + listing).status()).isEqualTo(404);
        assertThat(listVehicle(seller, asset, 150, key()).status()).as("취소 뒤 다시 올릴 수 있다").isEqualTo(201);
    }

    // --- 등록 자격 -----------------------------------------------------------

    @Test
    @DisplayName("생성·검사·저장을 모두 마치지 않은 차는 올릴 수 없다")
    void 미검증_차량_등록_차단() {
        Player seller = newPlayer(0);
        com.ssafy.seoulisland.support.PropertyFixtures.garage(jdbc, seller.id()); // 차 여러 대: 차고 슬롯

        String unvalidated = savedVehicle(seller);
        jdbc.update("UPDATE generation_artifacts SET validation_status='FAILED' WHERE id="
                + "(SELECT generation_artifact_id FROM generated_assets WHERE owned_asset_id=?::uuid)", unvalidated);
        assertNotSellable(seller, unvalidated, "NOT_VALIDATED");

        String unstored = savedVehicle(seller);
        jdbc.update("UPDATE uploaded_files SET expires_at=now()+interval '1 day' WHERE id="
                + "(SELECT uploaded_file_id FROM asset_files WHERE asset_id=?::uuid AND file_role='GLB')", unstored);
        assertNotSellable(seller, unstored, "NOT_STORED");

        String blocked = savedVehicle(seller);
        jdbc.update("UPDATE owned_assets SET tradable=false WHERE id=?::uuid", blocked);
        assertNotSellable(seller, blocked, "NOT_TRADABLE");

        String suspended = savedVehicle(seller);
        jdbc.update("UPDATE owned_assets SET lifecycle_status='SUSPENDED' WHERE id=?::uuid", suspended);
        assertNotSellable(seller, suspended, "NOT_ACTIVE");

        // 생성 계보가 없는 차(관리 지급 등)는 AI 차량 거래 대상이 아니다.
        String plain = jdbc.queryForObject("""
                INSERT INTO owned_assets(asset_type, owner_player_id, creator_player_id, lifecycle_status, tradable)
                VALUES ('VEHICLE', ?::uuid, ?::uuid, 'ACTIVE', true) RETURNING id::text
                """, String.class, seller.id(), seller.id());
        assertNotSellable(seller, plain, "NOT_GENERATED");

        Res mine = get(seller, "/api/v1/me/market/vehicles");
        assertThat(item(mine, unvalidated).get("blockReason")).isEqualTo("NOT_VALIDATED");
        assertThat(item(mine, plain).get("sellable")).isEqualTo(false);
        assertThat(count("SELECT count(*) FROM vehicle_listings WHERE seller_player_id=?::uuid", seller.id())).isZero();
    }

    @Test
    @DisplayName("다른 주민의 차를 올리거나, 남의 판매 글을 바꾸거나, GLB 주소를 끼워 넣을 수 없다")
    void 타인_차량_등록_차단() {
        Player owner = newPlayer(0), other = newPlayer(1000);
        String asset = savedVehicle(owner);

        Res stolen = listVehicle(other, asset, 1, key());
        assertThat(stolen.status()).isEqualTo(403);
        assertThat(stolen.code()).isEqualTo("NOT_VEHICLE_OWNER");
        assertThat(listVehicle(other, UUID.randomUUID().toString(), 1, key()).status()).isEqualTo(404);

        Map<String, Object> tampered = new LinkedHashMap<>();
        tampered.put("vehicleAssetId", asset);
        tampered.put("price", 100);
        tampered.put("glbUrl", "https://evil.example/car.glb");
        assertThat(write(owner, "POST", "/api/v1/market/vehicle-listings", tampered, key(), null).status()).isEqualTo(400);

        String listing = (String) listVehicle(owner, asset, 100, key()).body().get("id");
        assertThat(write(other, "PATCH", "/api/v1/market/vehicle-listings/" + listing, Map.of("price", 1), key(), "\"1\"").code())
                .isEqualTo("NOT_VEHICLE_OWNER");
        assertThat(write(other, "DELETE", "/api/v1/market/vehicle-listings/" + listing, null, key(), "\"1\"").code())
                .isEqualTo("NOT_VEHICLE_OWNER");
        assertThat(write(other, "POST", "/api/v1/market/vehicle-listings/" + listing + "/purchase",
                Map.of("price", 1), key(), "\"1\"").status()).as("구매 본문으로 값을 보낼 수 없다").isEqualTo(400);

        // CSRF 토큰 없는 쓰기는 막힌다.
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Cookie", other.session());
        headers.put("Idempotency-Key", key());
        headers.put("If-Match", "\"1\"");
        assertThat(api().sendWithHeaders("POST", "/api/v1/market/vehicle-listings/" + listing + "/purchase", null, headers)
                .status()).isEqualTo(403);
        assertThat(owner(asset)).isEqualTo(owner.id());
    }

    // --- 결제 검사 -----------------------------------------------------------

    @Test
    @DisplayName("잔액이 모자라거나 자기 차를 사려 하면 아무것도 바뀌지 않는다")
    void 잔액_부족과_자기_차량_구매() {
        Player seller = newPlayer(500), poor = newPlayer(50);
        String asset = savedVehicle(seller);
        String listing = (String) listVehicle(seller, asset, 100, key()).body().get("id");

        Res insufficient = buy(poor, listing, "\"1\"", key());
        assertThat(insufficient.status()).isEqualTo(422);
        assertThat(insufficient.code()).isEqualTo("INSUFFICIENT_COIN");

        Res own = buy(seller, listing, "\"1\"", key());
        assertThat(own.status()).isEqualTo(409);
        assertThat(own.code()).isEqualTo("OWN_VEHICLE");

        // 등록 뒤 운영 정지된 차는 진열에서 빠지고, 구매도 다시 검사해 막는다.
        jdbc.update("UPDATE owned_assets SET tradable=false WHERE id=?::uuid", asset);
        assertThat(get(poor, "/api/v1/market/vehicle-listings?size=100").list("items"))
                .noneSatisfy(row -> assertThat(((Map<?, ?>) row).get("id")).isEqualTo(listing));
        jdbc.update("UPDATE players SET coin_balance=1000 WHERE id=?::uuid", poor.id());
        assertThat(buy(poor, listing, "\"1\"", key()).code()).isEqualTo("VEHICLE_NOT_AVAILABLE");
        jdbc.update("UPDATE players SET coin_balance=50 WHERE id=?::uuid", poor.id());
        jdbc.update("UPDATE owned_assets SET tradable=true WHERE id=?::uuid", asset);

        assertThat(balance(poor)).isEqualTo(50);
        assertThat(balance(seller)).isEqualTo(500);
        assertThat(owner(asset)).isEqualTo(seller.id());
        assertThat(count("SELECT count(*) FROM vehicle_trades WHERE listing_id=?::uuid", listing)).isZero();
        assertThat(get(seller, "/api/v1/market/vehicle-listings/" + listing).body().get("status")).isEqualTo("ACTIVE");
    }

    @Test
    @DisplayName("여러 주민이 동시에 사도 한 명만 성공하고 돈은 한 번만 움직인다")
    void 동시_구매() throws Exception {
        Player seller = newPlayer(0);
        String asset = savedVehicle(seller);
        String listing = (String) listVehicle(seller, asset, 100, key()).body().get("id");
        List<Player> buyers = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            buyers.add(newPlayer(1000));
        }

        List<Res> results = race(buyers.size(), i -> buy(buyers.get(i), listing, "\"1\"", key()));

        assertThat(results.stream().filter(r -> r.status() == 201).count()).isEqualTo(1);
        assertThat(results).allSatisfy(r -> assertThat(r.status()).isIn(201, 409, 412));
        String winner = buyers.get(indexOf(results, 201)).id();
        assertThat(owner(asset)).isEqualTo(winner);
        assertThat(balance(seller)).isEqualTo(95);
        assertThat(buyers.stream().mapToLong(this::balance).sum()).isEqualTo(8 * 1000 - 100);
        assertThat(count("SELECT count(*) FROM vehicle_trades WHERE listing_id=?::uuid", listing)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM asset_transfers WHERE asset_id=?::uuid AND transfer_type='PURCHASE'", asset)).isEqualTo(1);
    }

    @Test
    @DisplayName("같은 키 재시도는 첫 응답을 돌려주고, 다른 키 중복 요청은 판매 완료로 막힌다")
    void 중복_요청() throws Exception {
        Player seller = newPlayer(0), buyer = newPlayer(1000);
        String asset = savedVehicle(seller);
        String listing = (String) listVehicle(seller, asset, 100, key()).body().get("id");

        String same = key();
        List<Res> sameKey = race(6, i -> buy(buyer, listing, "\"1\"", same));
        assertThat(sameKey).allSatisfy(r -> assertThat(r.status()).isEqualTo(201));
        assertThat(sameKey.stream().map(r -> r.body().get("tradeId")).distinct()).hasSize(1);

        Res otherKey = buy(buyer, listing, "\"1\"", key());
        assertThat(otherKey.code()).isEqualTo("LISTING_SOLD");
        assertThat(buy(buyer, listing, "\"2\"", same).code()).as("같은 키를 다른 요청에 재사용").isEqualTo("IDEMPOTENCY_KEY_REUSED");

        assertThat(balance(buyer)).isEqualTo(900);
        assertThat(balance(seller)).isEqualTo(95);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid AND reason_type='MARKET_BUY'", buyer.id()))
                .isEqualTo(1);

        // 등록도 같은 키 재시도는 같은 판매 글이다.
        String relistKey = key();
        Res first = listVehicle(buyer, asset, 300, relistKey);
        Res retried = listVehicle(buyer, asset, 300, relistKey);
        assertThat(retried.body().get("id")).isEqualTo(first.body().get("id"));
        assertThat(count("SELECT count(*) FROM vehicle_listings WHERE vehicle_asset_id=?::uuid AND status='ACTIVE'", asset)).isEqualTo(1);
    }

    @Test
    @DisplayName("소유권 이력 저장이 실패하면 결제·정산·판매 완료·소유자 변경이 모두 되돌려진다")
    void 거래_실패_전체_롤백() {
        Player seller = newPlayer(0), buyer = newPlayer(1000);
        String asset = savedVehicle(seller);
        assertThat(selectVehicle(seller, asset).status()).isEqualTo(200);
        String listing = (String) listVehicle(seller, asset, 100, key()).body().get("id");
        String constraint = "vehicle_market_test_" + UUID.randomUUID().toString().replace("-", "");
        String retry = key();
        // 결제·정산·판매 완료·소유자 변경 뒤의 이력 INSERT 만 실패시킨다.
        jdbc.execute("ALTER TABLE asset_transfers ADD CONSTRAINT " + constraint
                + " CHECK (to_player_id <> '" + buyer.id() + "') NOT VALID");
        try {
            Res failed = buy(buyer, listing, "\"1\"", retry);
            assertThat(failed.status()).isGreaterThanOrEqualTo(400);
            assertThat(balance(buyer)).isEqualTo(1000);
            assertThat(balance(seller)).isZero();
            assertThat(owner(asset)).isEqualTo(seller.id());
            assertThat(get(seller, "/api/v1/market/vehicle-listings/" + listing).body().get("status")).isEqualTo("ACTIVE");
            assertThat(count("SELECT count(*) FROM vehicle_trades WHERE listing_id=?::uuid", listing)).isZero();
            assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid", buyer.id())).isZero();
            assertThat(count("SELECT count(*) FROM business_operations WHERE actor_player_id=?::uuid AND operation_type='MARKET_VEHICLE_BUY'",
                    buyer.id())).isZero();
            assertThat(get(seller, "/api/v1/me/worlds/" + worldId() + "/active-vehicle").body().get("vehicleAssetId"))
                    .as("판매자의 활성 차량도 그대로").isEqualTo(asset);
        } finally {
            jdbc.execute("ALTER TABLE asset_transfers DROP CONSTRAINT " + constraint);
        }
        assertThat(buy(buyer, listing, "\"1\"", retry).status()).as("같은 키로 다시 시도하면 성공").isEqualTo(201);
        assertThat(owner(asset)).isEqualTo(buyer.id());
        assertThat(balance(buyer)).isEqualTo(900);
    }

    @Test
    @DisplayName("판매자 차고에 세운 차가 팔리면 주차가 풀리고 버전이 올라 이전 화면의 요청은 409 다")
    void 주차된_차량_이전() {
        Player seller = newPlayer(0), buyer = newPlayer(1000);
        String garage = com.ssafy.seoulisland.support.PropertyFixtures.garage(jdbc, seller.id()).toString();
        String asset = savedVehicle(seller);
        Res parked = park(seller, asset, garage, 0);
        assertThat(parked.status()).as(parked.body().toString()).isEqualTo(200);
        assertThat(num(parked.body().get("rowVersion"))).isEqualTo(1);
        String listing = (String) listVehicle(seller, asset, 100, key()).body().get("id");

        assertThat(buy(buyer, listing, "\"1\"", key()).status()).isEqualTo(201);
        assertThat(jdbc.queryForObject("SELECT parked_property_asset_id IS NULL FROM vehicle_instances WHERE owned_asset_id=?::uuid", Boolean.class, asset)).isTrue();
        assertThat(count("SELECT row_version FROM vehicle_instances WHERE owned_asset_id=?::uuid", asset)).isEqualTo(2);
        assertThat(count("SELECT count(*) FROM vehicle_instances WHERE parked_property_asset_id=?::uuid", garage)).isZero();
        assertThat(park(seller, asset, garage, 2).code()).isEqualTo("VEHICLE_NOT_OWNED");
        assertThat(park(buyer, asset, null, 1).status()).as("이미 빠진 상태와 같은 목표는 200").isEqualTo(200);
        String buyerGarage = com.ssafy.seoulisland.support.PropertyFixtures.garage(jdbc, buyer.id()).toString();
        assertThat(park(buyer, asset, buyerGarage, 1).code()).isEqualTo("STALE_VEHICLE_VERSION");
        assertThat(park(buyer, asset, buyerGarage, 2).status()).isEqualTo(200);
        assertThat(count("""
                SELECT count(*) FROM vehicle_instances vi JOIN owned_assets v ON v.id=vi.owned_asset_id
                JOIN owned_assets p ON p.id=vi.parked_property_asset_id WHERE v.owner_player_id<>p.owner_player_id
                """)).isZero();
    }

    @Test
    @DisplayName("차를 둘 자리가 없는 구매자는 살 수 없고 아무것도 바뀌지 않는다")
    void 차량_한도_초과_구매_차단() {
        Player seller = newPlayer(0), buyer = newPlayer(1000);
        String asset = savedVehicle(seller);
        savedVehicle(buyer); // 기본 1칸을 이미 씀
        String listing = (String) listVehicle(seller, asset, 100, key()).body().get("id");

        Res denied = buy(buyer, listing, "\"1\"", key());
        assertThat(denied.status()).isEqualTo(409);
        assertThat(denied.code()).isEqualTo("VEHICLE_CAPACITY_EXCEEDED");
        assertThat(balance(buyer)).isEqualTo(1000);
        assertThat(owner(asset)).isEqualTo(seller.id());
        assertThat(get(buyer, "/api/v1/market/vehicle-listings/" + listing).body().get("status")).isEqualTo("ACTIVE");

        com.ssafy.seoulisland.support.PropertyFixtures.garage(jdbc, buyer.id());
        assertThat(buy(buyer, listing, "\"1\"", key()).status()).isEqualTo(201);
    }

    // --- 도우미 -------------------------------------------------------------

    private record Player(String session, String id, String csrfHeader, String csrfToken) {
    }

    private static String key() {
        return UUID.randomUUID().toString();
    }

    private Player newPlayer(long coins) {
        String session = api().newSession();
        String id = (String) api().send("GET", "/api/v1/me", null, session).child("player").get("id");
        jdbc.update("UPDATE players SET coin_balance = ? WHERE id = ?::uuid", coins, id);
        Res csrf = api().send("GET", "/api/v1/auth/csrf", null, session);
        return new Player(session, id, (String) csrf.body().get("headerName"), (String) csrf.body().get("token"));
    }

    /** 실제 생성 경로로 만든 차를 저장한다. 정본 저장 가격은 0 벨(V9)이다. */
    private String savedVehicle(Player owner) {
        String jobId = new GenerationFixtures(api(), jdbc).succeededJob(owner.session());
        Res saved = api().sendWithHeaders("POST", "/api/v1/generation-jobs/" + jobId + "/save", null,
                Map.of("Idempotency-Key", key(), "Cookie", owner.session()));
        assertThat(saved.status()).as(saved.body().toString()).isEqualTo(201);
        return (String) saved.body().get("assetId");
    }

    private Res get(Player player, String path) {
        return api().send("GET", path, null, player.session());
    }

    private Res write(Player player, String method, String path, Object body, String key, String ifMatch) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Cookie", player.session());
        headers.put(player.csrfHeader(), player.csrfToken());
        headers.put("X-Player-ID", player.id());
        if (key != null) {
            headers.put("Idempotency-Key", key);
        }
        if (ifMatch != null) {
            headers.put("If-Match", ifMatch);
        }
        return api().sendWithHeaders(method, path, body, headers);
    }

    private Res listVehicle(Player seller, String asset, long price, String key) {
        return write(seller, "POST", "/api/v1/market/vehicle-listings", Map.of("vehicleAssetId", asset, "price", price), key, null);
    }

    private Res buy(Player buyer, String listing, String ifMatch, String key) {
        return write(buyer, "POST", "/api/v1/market/vehicle-listings/" + listing + "/purchase", null, key, ifMatch);
    }

    private Res park(Player player, String asset, String property, long version) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("propertyId", property);
        body.put("expectedRowVersion", version);
        return write(player, "PUT", "/api/v1/me/vehicles/" + asset + "/parking", body, null, null);
    }

    private Res selectVehicle(Player player, String asset) {
        return api().send("PUT", "/api/v1/me/worlds/" + worldId() + "/active-vehicle",
                Map.of("vehicleAssetId", asset), player.session());
    }

    private void assertNotSellable(Player seller, String asset, String reason) {
        Res res = listVehicle(seller, asset, 100, key());
        assertThat(res.status()).as(res.body().toString()).isEqualTo(409);
        assertThat(res.code()).isEqualTo("VEHICLE_NOT_SELLABLE");
        assertThat(res.details().get("reason")).isEqualTo(reason);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> item(Res mine, String asset) {
        return mine.list("items").stream().map(row -> (Map<String, Object>) row)
                .filter(row -> asset.equals(row.get("vehicleAssetId"))).findFirst().orElseThrow();
    }

    @SuppressWarnings("unchecked")
    private List<Object> assetIds(Player player) {
        return get(player, "/api/v1/me/assets?type=VEHICLE").list("items").stream()
                .map(row -> ((Map<String, Object>) row).get("assetId")).toList();
    }

    private List<Res> race(int threads, java.util.function.IntFunction<Res> call) throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(threads)) {
            List<Future<Res>> futures = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                int index = i;
                futures.add(pool.submit(() -> {
                    start.await();
                    return call.apply(index);
                }));
            }
            start.countDown();
            List<Res> results = new ArrayList<>();
            for (Future<Res> future : futures) {
                results.add(future.get(30, TimeUnit.SECONDS));
            }
            return results;
        }
    }

    private static int indexOf(List<Res> results, int status) {
        for (int i = 0; i < results.size(); i++) {
            if (results.get(i).status() == status) {
                return i;
            }
        }
        throw new IllegalStateException("status " + status + " 없음");
    }

    private static long num(Object value) {
        return ((Number) value).longValue();
    }

    private long balance(Player player) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?::uuid", Long.class, player.id());
    }

    private String owner(String asset) {
        return jdbc.queryForObject("SELECT owner_player_id::text FROM owned_assets WHERE id = ?::uuid", String.class, asset);
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }

    private String worldId() {
        return jdbc.queryForObject("SELECT id::text FROM worlds WHERE code='seoul-island'", String.class);
    }
}
