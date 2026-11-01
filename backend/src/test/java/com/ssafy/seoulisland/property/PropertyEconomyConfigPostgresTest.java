package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Proxy;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

import com.ssafy.seoulisland.support.LedgerInvariant;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 가격 · 조건 서버 관리 (11번 4-b). 설정을 바꾼 서버에서 규칙 · 응답이 설정값을 따르는지, 화면이 보낸 값으로 못 바꾸는지 본다.
 * 기본값(= 예전 동작)은 PropertyEconomyPostgresTest · LoanPostgresTest · PropertyEconomyPropertiesTest 가 본다.
 */
@Tag("postgres")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.property.max-held=3", "app.property.sell-rate-bp=8000", "app.property.sell-fee-bp=1000",
        "app.property.resale-cooldown-minutes=30",
        "app.loan.ltv-pct=50", "app.loan.daily-rate-bps=200", "app.loan.term-days=10", "app.loan.grace-days=3",
        "app.loan.min-cash=20", "app.loan.max-cash=300", "app.loan.max-active=2",
        "app.upkeep.home-weekly.STUDIO=90", "app.upkeep.vehicle-weekly=70", "app.upkeep.max-billed-vehicles=1"})
@ActiveProfiles({"test", "local"})
@org.springframework.test.context.ContextConfiguration(initializers = com.ssafy.seoulisland.support.PostgresInitializer.class)
@Import(PropertyEconomyConfigPostgresTest.Config.class)
class PropertyEconomyConfigPostgresTest {
    static final String PASSWORD = "TestPassword123!";

    /** 이 스레드에서 JdbcClient 로 보낸 SQL 수. */
    static final ThreadLocal<AtomicLong> STATEMENTS = new ThreadLocal<>();

    @TestConfiguration
    static class Config {
        @Bean static BeanPostProcessor countingJdbcClient() {
            return new BeanPostProcessor() {
                @Override public Object postProcessAfterInitialization(Object bean, String name) {
                    if (!(bean instanceof JdbcClient target)) return bean;
                    return Proxy.newProxyInstance(JdbcClient.class.getClassLoader(), new Class<?>[] {JdbcClient.class}, (p, m, args) -> {
                        var counter = STATEMENTS.get();
                        if (counter != null && m.getName().equals("sql")) counter.incrementAndGet();
                        try { return m.invoke(target, args); }
                        catch (java.lang.reflect.InvocationTargetException e) { throw e.getCause(); }
                    });
                }
            };
        }
    }

    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    @Autowired PropertyMarketSummary market;

    class User {
        final HttpClient http = HttpClient.newBuilder().cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL)).build();
        final String login = "c" + UUID.randomUUID().toString().replace("-", "").substring(0, 18);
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
        HttpResponse<String> send(String method, String path, String key, Object body) throws Exception {
            var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1" + path)).timeout(Duration.ofSeconds(30));
            if (token != null) b.header("X-CSRF-TOKEN", token);
            if (key != null) b.header("Idempotency-Key", key);
            if (body != null) b.header("Content-Type", "application/json");
            var pub = body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body));
            return http.send(b.method(method, pub).build(), HttpResponse.BodyHandlers.ofString());
        }
        JsonNode call(String method, String path, String key, Object body, int expected) throws Exception {
            var res = send(method, path, key, body);
            assertThat(res.statusCode()).as("%s %s: %s", method, path, res.body()).isEqualTo(expected);
            return res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body());
        }
        UUID own(UUID parcel) throws Exception { return UUID.fromString(call("POST", "/property-parcels/" + parcel + "/purchase", key(), null, 201).path("propertyId").asText()); }
        JsonNode item(UUID property) throws Exception {
            for (JsonNode it : call("GET", "/me/properties", null, null, 200).path("items"))
                if (it.path("propertyId").asText().equals(property.toString())) return it;
            throw new AssertionError("내 부동산에 없음: " + property);
        }
        long balance() throws Exception { return call("GET", "/me/wallet", null, null, 200).path("coinBalance").asLong(); }
        void coins(long c) { db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(c, player).update(); mark = LedgerInvariant.mark(db, player); }
        void invariant() { LedgerInvariant.check(db, mark); }
    }

    static String key() { return UUID.randomUUID().toString(); }

    UUID parcel(String district, long price, String saleStatus) {
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sale_status,furniture_allowance,sort_order) VALUES(?,?,?,?,'STUDIO','SMALL_GARAGE',?,?,'{}'::jsonb,3000)")
                .params(id, "C-" + id.toString().substring(0, 8), "설정 " + id.toString().substring(0, 4), district, price, saleStatus).update();
        return id;
    }

    UUID parcel(long price) { return parcel("종로구", price, "AVAILABLE"); }

    long count(String sql, Object... params) { return db.sql(sql).params(params).query(Long.class).single(); }

    long statements(Runnable call) {
        STATEMENTS.set(new AtomicLong());
        try { call.run(); return STATEMENTS.get().get(); }
        finally { STATEMENTS.remove(); }
    }

    // --- 대출 ---------------------------------------------------------------------

    @Test void loans_follow_the_configured_ltv_rate_term_cash_range_and_count() throws Exception {
        User u = new User(); u.coins(5_000);
        var rules = u.call("GET", "/loans", null, null, 200).path("rules");
        assertThat(rules.path("ltvPct").asInt()).isEqualTo(50);
        assertThat(rules.path("dailyRatePct").asDouble()).isEqualTo(2.0);
        assertThat(rules.path("termDays").asInt()).isEqualTo(10);
        assertThat(rules.path("graceDays").asInt()).isEqualTo(3);
        assertThat(rules.path("minCash").asLong()).isEqualTo(20);
        assertThat(rules.path("maxCash").asLong()).isEqualTo(300);
        assertThat(rules.path("maxActive").asInt()).isEqualTo(2);

        UUID p = parcel(2000);
        var over = u.call("POST", "/loans/mortgage", key(), Map.of("parcelId", p, "loanAmount", 1001), 422);
        assertThat(over.path("code").asText()).isEqualTo("LOAN_LIMIT");
        assertThat(over.path("details").path("limit").asLong()).as("집값 2,000 의 50%").isEqualTo(1000);
        // 화면이 LTV · 이자율을 본문에 끼워 넣어도 받지 않는다
        var forged = u.send("POST", "/loans/mortgage", key(), Map.of("parcelId", p, "loanAmount", 1400, "ltvPct", 99, "dailyRateBps", 0));
        assertThat(forged.statusCode()).as(forged.body()).isEqualTo(400);
        assertThat(count("SELECT count(*) FROM loans WHERE player_id=?", u.player)).isZero();

        var mortgage = u.call("POST", "/loans/mortgage", key(), Map.of("parcelId", p, "loanAmount", 500), 201);
        UUID house = UUID.fromString(mortgage.path("propertyId").asText());
        var row = db.sql("""
                SELECT daily_rate_bps, extract(epoch FROM due_at - created_at)::bigint AS term, extract(epoch FROM foreclose_at - created_at)::bigint AS foreclose
                FROM loans WHERE player_id=?
                """).param(u.player).query((rs, i) -> new long[] {rs.getLong(1), rs.getLong(2), rs.getLong(3)}).single();
        assertThat(row[0]).as("이자율은 행에 저장").isEqualTo(200);
        assertThat(row[1]).as("기한 10일").isEqualTo(Duration.ofDays(10).toSeconds());
        assertThat(row[2]).as("압류 = 기한 + 유예 3일").isEqualTo(Duration.ofDays(13).toSeconds());

        var collateral = u.call("GET", "/loans", null, null, 200).path("collateral").get(0);
        assertThat(collateral.path("cashLimit").asLong()).as("min(1회 최대 300, 한도 1,000 − 500)").isEqualTo(300);
        assertThat(u.call("POST", "/loans/cash", key(), Map.of("propertyId", house, "amount", 19), 400).path("code").asText()).isEqualTo("INVALID_AMOUNT");
        assertThat(u.call("POST", "/loans/cash", key(), Map.of("propertyId", house, "amount", 301), 400).path("code").asText()).isEqualTo("INVALID_AMOUNT");
        u.call("POST", "/loans/cash", key(), Map.of("propertyId", house, "amount", 300), 201);
        var tooMany = u.call("POST", "/loans/cash", key(), Map.of("propertyId", house, "amount", 20), 409);
        assertThat(tooMany.path("code").asText()).isEqualTo("TOO_MANY_LOANS");
        assertThat(tooMany.path("details").path("maxActive").asInt()).isEqualTo(2);
        assertThat(u.balance()).isEqualTo(5_000 + 500 - 2000 + 300);
        u.invariant();
    }

    // --- 유지비 -------------------------------------------------------------------

    @Test void upkeep_bill_uses_the_configured_amounts() throws Exception {
        User u = new User(); u.coins(5_000);
        u.own(parcel(100));
        for (int i = 0; i < 2; i++) {
            UUID car = UUID.randomUUID();
            db.sql("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status,tradable) VALUES(?,'VEHICLE',?,'ACTIVE',false)").params(car, u.player).update();
            db.sql("INSERT INTO vehicle_instances(owned_asset_id,vehicle_template_id) VALUES(?,(SELECT id FROM vehicle_templates LIMIT 1))").param(car).update();
        }
        u.coins(5_000);
        var view = u.call("GET", "/me/upkeep", null, null, 200);
        assertThat(view.path("bill").path("homeAmount").asLong()).as("STUDIO 90").isEqualTo(90);
        assertThat(view.path("bill").path("vehicles").asInt()).isEqualTo(2);
        assertThat(view.path("bill").path("vehicleAmount").asLong()).as("차 70 × 최대 1대").isEqualTo(70);
        assertThat(view.path("bill").path("total").asLong()).isEqualTo(160);
        assertThat(view.path("rates").path("homeWeekly").path("STUDIO").asLong()).isEqualTo(90);
        assertThat(view.path("rates").path("homeWeekly").path("DELUXE").asLong()).as("안 넣은 등급은 기본값").isEqualTo(150);
        var paid = u.call("POST", "/me/upkeep/settle", key(), null, 200);
        assertThat(paid.path("total").asLong()).isEqualTo(160);
        assertThat(u.balance()).isEqualTo(5_000 - 160);
        u.invariant();
    }

    // --- 보유 한도 ----------------------------------------------------------------

    @Test void holding_limit_follows_the_setting_in_errors_and_responses() throws Exception {
        User u = new User(); u.coins(10_000);
        for (int i = 0; i < 3; i++) u.own(parcel(100));
        UUID fourth = parcel(100);
        var denied = u.call("POST", "/property-parcels/" + fourth + "/purchase", key(), null, 409);
        assertThat(denied.path("code").asText()).isEqualTo("PROPERTY_LIMIT_REACHED");
        assertThat(denied.path("details").path("maxProperties").asInt()).isEqualTo(3);
        var mortgage = u.call("POST", "/loans/mortgage", key(), Map.of("parcelId", fourth, "loanAmount", 50), 409);
        assertThat(mortgage.path("code").asText()).isEqualTo("PROPERTY_LIMIT_REACHED");
        assertThat(u.call("GET", "/properties", null, null, 200).path("maxProperties").asInt()).isEqualTo(3);
        assertThat(u.call("GET", "/properties/" + fourth, null, null, 200).path("requirements").path("blockers").toString()).contains("PROPERTY_LIMIT_REACHED");
        assertThat(u.call("GET", "/me/properties", null, null, 200).path("maxProperties").asInt()).isEqualTo(3);
        assertThat(u.balance()).isEqualTo(10_000 - 300);
        assertThat(count("SELECT count(*) FROM loans WHERE player_id=?", u.player)).isZero();
        u.invariant();
    }

    // --- 재판매 대기 · 매입률 ------------------------------------------------------

    @Test void resale_cooldown_uses_the_db_purchase_time_and_cannot_be_bypassed() throws Exception {
        User u = new User(); u.coins(5_000);
        UUID house = u.own(parcel(1000));
        Instant bought = db.sql("SELECT created_at FROM property_instances WHERE owned_asset_id=?").param(house).query(OffsetDateTime.class).single().toInstant();
        Instant expected = bought.plus(Duration.ofMinutes(30));

        var item = u.item(house);
        assertThat(item.path("canSell").asBoolean()).isFalse();
        assertThat(item.path("sellBlockers").get(0).path("code").asText()).isEqualTo("PROPERTY_RESALE_COOLDOWN");
        assertThat(Instant.parse(item.path("sellBlockers").get(0).path("details").path("availableAt").asText())).isEqualTo(expected);

        var cooling = u.call("POST", "/me/properties/" + house + "/sell", key(), null, 409);
        assertThat(cooling.path("code").asText()).isEqualTo("PROPERTY_RESALE_COOLDOWN");
        assertThat(Instant.parse(cooling.path("details").path("availableAt").asText())).as("서버가 DB 구매 시각으로 계산").isEqualTo(expected);
        // 위조: 본문에 옛 구매 시각 → 본문 자체를 받지 않는다 / 쿼리 파라미터 → 무시하고 여전히 409
        var body = u.send("POST", "/me/properties/" + house + "/sell", key(), Map.of("purchasedAt", "2000-01-01T00:00:00Z"));
        assertThat(body.statusCode()).as(body.body()).isEqualTo(400);
        assertThat(body.body()).contains("INVALID_REQUEST");
        var query = u.send("POST", "/me/properties/" + house + "/sell?purchasedAt=2000-01-01T00:00:00Z&resaleCooldownMinutes=0", key(), null);
        assertThat(query.statusCode()).as(query.body()).isEqualTo(409);
        assertThat(query.body()).contains("PROPERTY_RESALE_COOLDOWN");
        // 같은 키로 다시 보내도 막힌 채
        String k = key();
        u.call("POST", "/me/properties/" + house + "/sell", k, null, 409);
        u.call("POST", "/me/properties/" + house + "/sell", k, null, 409);
        assertThat(u.balance()).isEqualTo(4_000);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='PROPERTY_SELL'", u.player)).isZero();
        assertThat(count("SELECT count(*) FROM property_instances WHERE owned_asset_id=? AND released_at IS NULL", house)).isEqualTo(1);

        // 30분이 지나면 (DB 구매 시각을 옮겨 흉내) 팔린다 — 매입률 80% · 수수료 10% (설정이 DB 등급값을 덮음)
        db.sql("UPDATE property_instances SET created_at = now() - interval '31 minutes' WHERE owned_asset_id=?").param(house).update();
        var quote = u.item(house);
        assertThat(quote.path("canSell").asBoolean()).isTrue();
        assertThat(quote.path("sellQuote").path("gross").asLong()).isEqualTo(800);
        assertThat(quote.path("sellQuote").path("fee").asLong()).isEqualTo(100);
        var sold = u.call("POST", "/me/properties/" + house + "/sell", key(), null, 200);
        assertThat(sold.path("payout").asLong()).isEqualTo(700);
        assertThat(u.balance()).isEqualTo(4_700);
        u.invariant();
    }

    // --- 시장 요약 ----------------------------------------------------------------

    @Test void market_summary_counts_listed_parcels_and_recent_trades_per_district() throws Exception {
        String district = "설정구" + UUID.randomUUID().toString().substring(0, 6);
        UUID a = parcel(district, 1000, "AVAILABLE"), b = parcel(district, 2000, "AVAILABLE");
        parcel(district, 3000, "AVAILABLE");
        parcel(district, 99, "DISABLED"); // 판매 중지는 매물에서 빠진다
        User u = new User(); u.coins(10_000);
        u.own(a);
        UUID old = u.own(b);
        db.sql("UPDATE asset_transfers SET created_at = now() - interval '8 days' WHERE asset_id=?").param(old).update();

        market.evict();
        long first = statements(market::summary), cached = statements(market::summary);
        assertThat(first).as("고정 쿼리 1개").isEqualTo(1);
        assertThat(cached).as("60초 캐시").isZero();

        var all = u.call("GET", "/property-market/summary", null, null, 200);
        JsonNode row = null;
        for (JsonNode d : all.path("districts")) if (d.path("district").asText().equals(district)) row = d;
        assertThat(row).as("요약에 지역이 있음: %s", all).isNotNull();
        assertThat(row.path("parcels").asLong()).isEqualTo(3);
        assertThat(row.path("remaining").asLong()).isEqualTo(1);
        assertThat(row.path("minPrice").asLong()).isEqualTo(1000);
        assertThat(row.path("maxPrice").asLong()).isEqualTo(3000);
        assertThat(row.path("recentTrades").asLong()).as("7일 안 거래만").isEqualTo(1);
        assertThat(all.path("tradeWindowDays").asInt()).isEqualTo(7);
        assertThat(all.path("cacheSeconds").asInt()).isEqualTo(60);
    }

    @Test void market_summary_ignores_injected_query_params_and_needs_login() throws Exception {
        User u = new User();
        parcel("주입구" + UUID.randomUUID().toString().substring(0, 6), 500, "AVAILABLE");
        market.evict();
        var forged = u.call("GET", "/property-market/summary?district=%27%3B%20DROP%20TABLE%20players%3B--&days=9999&limit=-1&sort=price", null, null, 200);
        long sql = statements(market::summary);
        assertThat(sql).as("파라미터를 보낸 요청도 같은 캐시를 채움 → 다시 쿼리하지 않음").isZero();
        var plain = u.call("GET", "/property-market/summary", null, null, 200);
        assertThat(forged).isEqualTo(plain);
        assertThat(forged.path("districts").size()).as("지역으로 걸러지지 않음").isGreaterThan(1);
        assertThat(forged.path("tradeWindowDays").asInt()).isEqualTo(7);
        assertThat(count("SELECT count(*) FROM players WHERE id=?", u.player)).isEqualTo(1);

        var anonymous = HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/property-market/summary")).GET().build(),
                HttpResponse.BodyHandlers.ofString());
        assertThat(anonymous.statusCode()).isEqualTo(401);
    }
}
