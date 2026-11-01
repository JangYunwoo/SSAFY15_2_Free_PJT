package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

import com.ssafy.seoulisland.support.LedgerInvariant;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 판매 견적 기준을 MIN_PURCHASE 로 켠 서버 (11번 4-a · D1). 기본값(CURRENT · 예전 동작)은 PropertyEconomyPostgresTest 가 본다.
 * 견적 = min(지금 값, 산 값 + 넓히기/건축) 의 85%. 가격이 올라도 기존 보유자가 팔아서 차익을 못 내야 한다.
 */
@Tag("postgres")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "app.property.sell-basis=MIN_PURCHASE")
@ActiveProfiles({"test", "local"})
@org.springframework.test.context.ContextConfiguration(initializers = com.ssafy.seoulisland.support.PostgresInitializer.class)
class PropertySellBasisPostgresTest {
    static final String PASSWORD = "TestPassword123!";

    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;

    class User {
        final HttpClient http = HttpClient.newBuilder().cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL)).build();
        final String login = "b" + UUID.randomUUID().toString().replace("-", "").substring(0, 18);
        String token; UUID player;
        LedgerInvariant.Mark mark;
        User() throws Exception {
            csrf();
            call("POST", "/auth/signup", null, Map.of("loginId", login, "password", PASSWORD, "nickname", login.substring(0, 8)), 201);
            csrf();
            player = UUID.fromString(call("POST", "/auth/login", null, Map.of("loginId", login, "password", PASSWORD), 200).path("player").path("id").asText());
            csrf();
        }
        void csrf() throws Exception { token = call("GET", "/auth/csrf", null, null, 200).path("token").asText(); }
        JsonNode call(String method, String path, String key, Object body, int expected) throws Exception {
            var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1" + path)).timeout(java.time.Duration.ofSeconds(30));
            if (token != null) b.header("X-CSRF-TOKEN", token);
            if (key != null) b.header("Idempotency-Key", key);
            if (body != null) b.header("Content-Type", "application/json");
            var pub = body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body));
            var res = http.send(b.method(method, pub).build(), HttpResponse.BodyHandlers.ofString());
            assertThat(res.statusCode()).as("%s %s: %s", method, path, res.body()).isEqualTo(expected);
            return res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body());
        }
        UUID own(UUID parcel) throws Exception { return UUID.fromString(call("POST", "/property-parcels/" + parcel + "/purchase", key(), null, 201).path("propertyId").asText()); }
        JsonNode quote(UUID property) throws Exception {
            for (JsonNode it : call("GET", "/me/properties", null, null, 200).path("items"))
                if (it.path("propertyId").asText().equals(property.toString())) return it.path("sellQuote");
            throw new AssertionError("내 부동산에 없음: " + property);
        }
        JsonNode sell(UUID property) throws Exception { return call("POST", "/me/properties/" + property + "/sell", key(), null, 200); }
        long balance() throws Exception { return call("GET", "/me/wallet", null, null, 200).path("coinBalance").asLong(); }
        void coins(long c) { db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(c, player).update(); mark = LedgerInvariant.mark(db, player); }
        void invariant() { LedgerInvariant.check(db, mark); }
    }

    static String key() { return UUID.randomUUID().toString(); }

    UUID parcel(String propertyClass, long price, boolean land) {
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,furniture_allowance,sort_order,development_stage,exterior_style) VALUES(?,?,?,'종로구','STUDIO',?,?,'{}'::jsonb,3000,?,?)")
                .params(id, "S-" + id.toString().substring(0, 8), "기준 " + id.toString().substring(0, 4), propertyClass, price,
                        land ? "LAND" : "BUILT", land ? "LAND" : "GARAGE").update();
        return id;
    }

    void price(UUID parcel, long price) { db.sql("UPDATE property_parcels SET base_price=? WHERE id=?").params(price, parcel).update(); }

    long trades(UUID player) {
        return db.sql("SELECT COALESCE(sum(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type IN ('PROPERTY_BUY','PROPERTY_SELL','PROPERTY_BUILD')")
                .param(player).query(Long.class).single();
    }

    @Test void sale_quote_never_exceeds_what_the_owner_paid_after_a_price_rise() throws Exception {
        User u = new User(); u.coins(10_000);
        UUID p = parcel("SMALL_GARAGE", 5000, false);
        UUID house = u.own(p);
        price(p, 9000);
        var q = u.quote(house);
        assertThat(q.path("currentPrice").asLong()).isEqualTo(9000);
        assertThat(q.path("purchasePrice").asLong()).isEqualTo(5000);
        assertThat(q.path("basis").asLong()).as("min(지금 값, 산 값)").isEqualTo(5000);
        assertThat(q.path("payout").asLong()).isEqualTo(4250);
        var sold = u.sell(house);
        assertThat(sold.path("basis").asLong()).isEqualTo(5000);
        assertThat(sold.path("currentPrice").asLong()).isEqualTo(9000);
        assertThat(sold.path("purchasePrice").asLong()).isEqualTo(5000);
        assertThat(sold.path("payout").asLong()).isEqualTo(4250);
        assertThat(trades(u.player)).as("가격이 올라도 사고팔면 손해").isEqualTo(-750).isNegative();
        assertThat(u.balance()).isEqualTo(10_000 - 750);
        u.invariant();
    }

    @Test void sale_quote_follows_a_price_drop() throws Exception {
        User u = new User(); u.coins(10_000);
        UUID p = parcel("SMALL_GARAGE", 5000, false);
        UUID house = u.own(p);
        price(p, 4000);
        var q = u.quote(house);
        assertThat(q.path("basis").asLong()).isEqualTo(4000);
        assertThat(q.path("payout").asLong()).isEqualTo(3400);
        assertThat(u.sell(house).path("payout").asLong()).isEqualTo(3400);
        assertThat(u.balance()).isEqualTo(10_000 - 5000 + 3400);
        u.invariant();
    }

    @Test void built_land_counts_its_build_cost_in_the_sale_basis() throws Exception {
        User u = new User(); u.coins(10_000);
        UUID p = parcel("LAND", 1000, true);
        UUID lot = u.own(p);
        u.call("POST", "/me/properties/" + lot + "/build", key(), Map.of("templateCode", "GARAGE"), 200); // 건축비 1,500
        long purchase = db.sql("SELECT purchase_price FROM property_instances WHERE owned_asset_id=?").param(lot).query(Long.class).single();
        assertThat(purchase).as("산 값 = 땅 1,000 + 건축 1,500").isEqualTo(2500);
        var collateral = u.call("GET", "/loans", null, null, 200).path("collateral").get(0);
        assertThat(collateral.path("price").asLong()).as("담보 한도도 건축비 포함").isEqualTo(2500);

        price(p, 4000); // 건축 뒤 매물 값이 올라도 기준은 낸 돈 2,500
        var q = u.quote(lot);
        assertThat(q.path("purchasePrice").asLong()).isEqualTo(2500);
        assertThat(q.path("basis").asLong()).isEqualTo(2500);
        assertThat(u.sell(lot).path("payout").asLong()).isEqualTo(2125);
        assertThat(trades(u.player)).isEqualTo(-1000 - 1500 + 2125);
        u.invariant();
    }
}
