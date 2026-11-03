package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.lang.reflect.Proxy;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.asset.AssetTransferRepository;
import com.ssafy.seoulisland.loan.LoanService;
import com.ssafy.seoulisland.support.LedgerInvariant;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 부동산 경제 MVP 를 실제 HTTP 세션 · PostgreSQL 에서 확인한다 (docs/designs/property-economy-mvp.md 테스트 목록).
 * 수익 시간은 가변 고정 시계로 옮긴다. 실제로 기다리지 않는다.
 */
@Tag("postgres")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test", "local"})
@org.springframework.test.context.ContextConfiguration(initializers = com.ssafy.seoulisland.support.PostgresInitializer.class)
@Import(PropertyEconomyPostgresTest.Config.class)
class PropertyEconomyPostgresTest {
    static final String PASSWORD = "TestPassword123!";

    /** 가변 고정 시계. 정해 두지 않으면 DB 시각을 쓴다. */
    static class TestClock implements PropertyClock {
        final PropertyClock db;
        volatile Instant fixed;
        TestClock(PropertyClock db) { this.db = db; }
        @Override public Instant now() { return fixed != null ? fixed : db.now(); }
        void set(Instant t) { fixed = t; }
        void plusSeconds(long s) { fixed = fixed.plusSeconds(s); }
    }

    /** 이 스레드에서 JdbcClient 로 보낸 SQL 수 (목록 조회가 부동산 수에 비례하지 않는지). */
    static final ThreadLocal<AtomicLong> STATEMENTS = new ThreadLocal<>();

    @TestConfiguration
    static class Config {
        @Bean @Primary TestClock testClock(JdbcClient db) { return new TestClock(new DbPropertyClock(db)); }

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
    @Autowired TestClock clock;
    @Autowired PropertyEconomyService economy;
    @Autowired LoanService loans;
    @Autowired AssetTransferRepository transfers;
    @Autowired PlatformTransactionManager txManager;
    @Autowired PropertyIncomeMail incomeMail;

    @AfterEach void resetClock() { clock.set(null); }

    class User {
        final HttpClient http = HttpClient.newBuilder().cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL)).build();
        final String login = "e" + UUID.randomUUID().toString().replace("-", "").substring(0, 18);
        String token; UUID player, account;
        User() throws Exception {
            csrf();
            call("POST", "/auth/signup", null, Map.of("loginId", login, "password", PASSWORD, "nickname", login.substring(0, 8)), 201);
            csrf();
            player = UUID.fromString(call("POST", "/auth/login", null, Map.of("loginId", login, "password", PASSWORD), 200).path("player").path("id").asText());
            account = UUID.fromString(call("GET", "/me", null, null, 200).path("account").path("id").asText());
            csrf();
        }
        void csrf() throws Exception { token = call("GET", "/auth/csrf", null, null, 200).path("token").asText(); }
        HttpResponse<String> send(String method, String path, String key, Object body) throws Exception {
            var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1" + path)).timeout(java.time.Duration.ofSeconds(30));
            if (token != null) b.header("X-CSRF-TOKEN", token);
            if (key != null) b.header("Idempotency-Key", key);
            if (body != null) b.header("Content-Type", "application/json");
            var pub = body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body instanceof String s ? s : json.writeValueAsString(body));
            return http.send(b.method(method, pub).build(), HttpResponse.BodyHandlers.ofString());
        }
        JsonNode call(String method, String path, String key, Object body, int expected) throws Exception {
            var res = send(method, path, key, body);
            assertThat(res.statusCode()).as("%s %s: %s", method, path, res.body()).isEqualTo(expected);
            return res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body());
        }
        JsonNode buy(UUID parcel, int expected) throws Exception { return call("POST", "/property-parcels/" + parcel + "/purchase", key(), null, expected); }
        UUID own(UUID parcel) throws Exception { return UUID.fromString(buy(parcel, 201).path("propertyId").asText()); }
        JsonNode claim(UUID property, String key, int expected) throws Exception { return call("POST", "/me/properties/" + property + "/claim-income", key, null, expected); }
        JsonNode sell(UUID property, String key, int expected) throws Exception { return call("POST", "/me/properties/" + property + "/sell", key, null, expected); }
        JsonNode mine() throws Exception { return call("GET", "/me/properties", null, null, 200); }
        LedgerInvariant.Mark mark;
        void coins(long c) { db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(c, player).update(); mark = LedgerInvariant.mark(db, player); }
        /** 11번 5-3 원장 불변식 (마지막 coins() 뒤부터) */
        void invariant() { LedgerInvariant.check(db, mark != null ? mark : LedgerInvariant.mark(db, player)); }
        long balance() throws Exception { return call("GET", "/me/wallet", null, null, 200).path("coinBalance").asLong(); }
    }

    static String key() { return UUID.randomUUID().toString(); }

    static final Map<String, String> TYPE = Map.of("SMALL_GARAGE", "STUDIO", "WORKSHOP", "DELUXE", "APARTMENT", "PENTHOUSE");

    // 실제 매물은 V20261026012038 부터 보유 수익 0 (사고팔기만). 계산 엔진(PropertyIncome · 정산 · 압류 정산)은 남아 있어서
    // 엔진을 검사하려고 테스트 필지에만 수익을 준다: 아파트 순 25냥/분 · 정비소 순 6냥/분 (예전 등급 값)
    static final Map<String, long[]> RATES = Map.of("APARTMENT", new long[] {40, 15}, "WORKSHOP", new long[] {9, 3});

    UUID parcel(String propertyClass, long price) {
        UUID id = UUID.randomUUID();
        long[] rate = RATES.get(propertyClass);
        db.sql("INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,building_code,unit_label,income_per_minute,maintenance_per_minute,furniture_allowance,sort_order) VALUES(?,?,?,?,?,?,?,?,?,?,?,'{}'::jsonb,3000)")
                .params(id, "E-" + id.toString().substring(0, 8), "경제 " + id.toString().substring(0, 4), "종로구", TYPE.get(propertyClass), propertyClass, price, propertyClass.equals("APARTMENT") ? id.toString() : null, propertyClass.equals("APARTMENT") ? "101호" : null, rate == null ? null : rate[0], rate == null ? null : rate[1]).update();
        return id;
    }

    UUID vehicle(UUID owner, String lifecycle) {
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status,tradable) VALUES(?,'VEHICLE',?,?,false)").params(id, owner, lifecycle).update();
        db.sql("INSERT INTO vehicle_instances(owned_asset_id,vehicle_template_id) VALUES(?,(SELECT id FROM vehicle_templates LIMIT 1))").param(id).update();
        return id;
    }

    long count(String sql, Object... params) { return db.sql(sql).params(params).query(Long.class).single(); }
    long income(UUID player) { return count("SELECT COALESCE(sum(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type='PROPERTY_INCOME'", player); }
    Instant cursor(UUID property) {
        return db.sql("SELECT income_calculated_at FROM property_instances WHERE owned_asset_id=?").param(property)
                .query(java.time.OffsetDateTime.class).single().toInstant();
    }
    JsonNode item(JsonNode mine, UUID property) {
        for (JsonNode it : mine.path("items")) if (it.path("propertyId").asText().equals(property.toString())) return it;
        throw new AssertionError("내 부동산에 없음: " + property);
    }

    static <T> List<T> race(List<Callable<T>> calls) throws Exception {
        var pool = Executors.newFixedThreadPool(calls.size());
        try {
            var start = new CountDownLatch(1);
            var futures = new ArrayList<Future<T>>();
            for (var c : calls) futures.add(pool.submit(() -> { start.await(); return c.call(); }));
            start.countDown();
            var out = new ArrayList<T>();
            for (var f : futures) out.add(f.get(60, TimeUnit.SECONDS));
            return out;
        } finally { pool.shutdownNow(); }
    }

    // --- 보유 한도 -------------------------------------------------------------

    @Test void market_records_only_real_price_changes_and_exposes_public_owner_name() throws Exception {
        User u = new User(); u.coins(10_000);
        UUID id = parcel("APARTMENT", 1500);
        String route = "/properties/" + id + "/market";
        var initial = u.call("GET", route, null, null, 200);
        assertThat(initial.path("ownerName").asText()).isEqualTo("동글서울 분양소");
        assertThat(initial.path("history").size()).isEqualTo(1);
        assertThat(initial.path("history").get(0).path("price").asLong()).isEqualTo(1500);
        db.sql("UPDATE property_parcels SET name=name, base_price=base_price WHERE id=?").param(id).update();
        assertThat(u.call("GET", route, null, null, 200).path("history").size()).isEqualTo(1);
        db.sql("UPDATE property_parcels SET base_price=1800 WHERE id=?").param(id).update();
        var changed = u.call("GET", route, null, null, 200);
        assertThat(changed.path("currentPrice").asLong()).isEqualTo(1800);
        assertThat(changed.path("history").size()).isEqualTo(2);
        assertThat(changed.path("history").get(1).path("price").asLong()).isEqualTo(1800);
        u.own(id);
        String nickname = db.sql("SELECT nickname FROM players WHERE id=?").param(u.player).query(String.class).single();
        assertThat(u.call("GET", route, null, null, 200).path("ownerName").asText()).isEqualTo(nickname);
        assertThat(u.call("GET", "/properties/"+UUID.randomUUID()+"/market", null, null, 404).path("code").asText()).isEqualTo("PARCEL_NOT_FOUND");
    }

    @Test void sixth_property_is_refused_even_with_a_mortgage_and_leaves_nothing_behind() throws Exception {
        User u = new User(); u.coins(100_000);
        for (int i = 0; i < 4; i++) u.own(parcel("SMALL_GARAGE", 100));
        UUID a = parcel("SMALL_GARAGE", 100), b = parcel("SMALL_GARAGE", 100);
        var statuses = race(List.of(() -> u.send("POST", "/property-parcels/" + a + "/purchase", key(), null).statusCode(),
                () -> u.send("POST", "/property-parcels/" + b + "/purchase", key(), null).statusCode()));
        assertThat(statuses).containsExactlyInAnyOrder(201, 409);
        assertThat(u.mine().path("heldProperties").asInt()).isEqualTo(5);

        UUID sixth = parcel("SMALL_GARAGE", 1000);
        assertThat(u.buy(sixth, 409).path("code").asText()).isEqualTo("PROPERTY_LIMIT_REACHED");
        u.coins(500);
        long balance = u.balance();
        var denied = u.call("POST", "/loans/mortgage", "mortgage-6th", Map.of("parcelId", sixth, "loanAmount", 600), 409);
        assertThat(denied.path("code").asText()).isEqualTo("PROPERTY_LIMIT_REACHED");
        assertThat(u.balance()).isEqualTo(balance);
        assertThat(count("SELECT count(*) FROM loans WHERE player_id=?", u.player)).isZero();
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='LOAN_DISBURSE'", u.player)).isZero();
        assertThat(count("SELECT count(*) FROM property_instances WHERE parcel_id=?", sixth)).isZero();
        assertThat(count("SELECT count(*) FROM business_operations WHERE actor_player_id=? AND operation_type='LOAN_MORTGAGE'", u.player)).isZero();
        assertThat(count("SELECT count(*) FROM owned_assets WHERE owner_player_id=? AND asset_type='PROPERTY'", u.player)).isEqualTo(5);
        var listed = u.call("GET", "/properties/" + sixth, null, null, 200);
        assertThat(listed.path("requirements").path("blockers").toString()).contains("PROPERTY_LIMIT_REACHED");
    }

    // --- 판매 ----------------------------------------------------------------

    @Test void sale_pays_out_once_replays_and_concurrent_keys_sell_once() throws Exception {
        User u = new User(); u.coins(5000);
        UUID house = u.own(parcel("SMALL_GARAGE", 1500));
        var mine = item(u.mine(), house);
        assertThat(mine.path("canSell").asBoolean()).isTrue();
        assertThat(mine.path("sellQuote").path("payout").asLong()).isEqualTo(1275);

        var sold = u.sell(house, "sell-1", 200);
        assertThat(sold.path("payout").asLong()).isEqualTo(1275);
        assertThat(sold.path("fee").asLong()).isEqualTo(75);
        assertThat(sold.path("coinBalance").asLong()).isEqualTo(3500 + 1275);
        assertThat(u.sell(house, "sell-1", 200)).isEqualTo(sold);
        assertThat(u.balance()).isEqualTo(4775);
        assertThat(u.sell(house, "sell-2", 409).path("code").asText()).isEqualTo("PROPERTY_ALREADY_SOLD");
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='PROPERTY_SELL'", u.player)).isEqualTo(1);

        UUID other = u.own(parcel("SMALL_GARAGE", 1000));
        var statuses = race(List.of(() -> u.send("POST", "/me/properties/" + other + "/sell", "a", null).statusCode(),
                () -> u.send("POST", "/me/properties/" + other + "/sell", "b", null).statusCode()));
        assertThat(statuses).containsExactlyInAnyOrder(200, 409);
        assertThat(count("SELECT count(*) FROM asset_transfers WHERE asset_id=? AND transfer_type='SALE'", other)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE reason_id=? AND reason_type='PROPERTY_SELL'", other)).isEqualTo(1);
        assertThat(u.mine().path("items").size()).isZero();
    }

    @Test void sale_records_a_system_buyback_with_no_recipient() throws Exception {
        User u = new User(); u.coins(5000);
        UUID house = u.own(parcel("SMALL_GARAGE", 1500));
        var sold = u.sell(house, key(), 200);
        var row = db.sql("SELECT from_player_id, to_player_id, business_operation_id FROM asset_transfers WHERE asset_id=? AND transfer_type='SALE'")
                .param(house).query((rs, i) -> new Object[] {rs.getObject(1), rs.getObject(2), rs.getObject(3)}).single();
        assertThat(row[0]).isEqualTo(u.player);
        assertThat(row[1]).isNull();
        assertThat(row[2].toString()).isEqualTo(sold.path("operationId").asText());

        // JPA 로 읽어도 받는 사람은 null (NPE 없음)
        UUID transferId = db.sql("SELECT id FROM asset_transfers WHERE asset_id=? AND transfer_type='SALE'").param(house).query(UUID.class).single();
        new TransactionTemplate(txManager).executeWithoutResult(s -> {
            var t = transfers.findById(transferId).orElseThrow();
            assertThat(t.getToPlayer()).isNull();
            assertThat(t.getFromPlayer().getId()).isEqualTo(u.player);
        });
        var history = u.call("GET", "/me/property-transfers", null, null, 200).path("items");
        var types = new ArrayList<String>();
        history.forEach(h -> { if (h.path("propertyId").asText().equals(house.toString())) types.add(h.path("transferType").asText() + ":" + h.path("counterparty").asText()); });
        assertThat(types).containsExactly("SALE:시스템 매입", "CREATE:분양");

        // CHECK: SALE 은 받는 사람 없음 · 다른 이전은 받는 사람 필수
        assertThatThrownBy(() -> db.sql("INSERT INTO asset_transfers(id,asset_id,from_player_id,to_player_id,transfer_type) VALUES(?,?,?,?,'SALE')")
                .params(UUID.randomUUID(), house, u.player, u.player).update()).isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> db.sql("INSERT INTO asset_transfers(id,asset_id,from_player_id,to_player_id,transfer_type) VALUES(?,?,?,NULL,'PURCHASE')")
                .params(UUID.randomUUID(), house, u.player).update()).isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> db.sql("INSERT INTO asset_transfers(id,asset_id,from_player_id,to_player_id,transfer_type) VALUES(?,?,NULL,NULL,'SALE')")
                .params(UUID.randomUUID(), house).update()).isInstanceOf(DataIntegrityViolationException.class);
    }

    // 차고 칸 · 주차 제도 폐지 (V20261026021123): 차를 몇 대 가졌든 차 때문에 판매가 막히지 않는다. 막는 건 대출 담보뿐
    @Test void only_collateral_blocks_the_sale_never_vehicles() throws Exception {
        User u = new User(); u.coins(10_000);
        UUID workshop = u.own(parcel("WORKSHOP", 3000));
        for (int i = 0; i < 6; i++) vehicle(u.player, i % 2 == 0 ? "ACTIVE" : "PENDING");
        var view = item(u.mine(), workshop);
        assertThat(view.path("canSell").asBoolean()).isTrue();
        assertThat(view.path("sellBlockers").size()).isZero();
        assertThat(view.has("garageSlots") || view.has("occupancy") || view.has("parkedVehicles")).as("차고 칸 · 주차 필드 없음").isFalse();
        assertThat(u.mine().has("capacity") || u.mine().has("vehicles")).isFalse();
        u.sell(workshop, key(), 200);
        assertThat(count("SELECT count(*) FROM owned_assets WHERE owner_player_id=? AND asset_type='VEHICLE' AND lifecycle_status<>'BURNED'", u.player)).as("차는 그대로").isEqualTo(6);

        // 담보: ACTIVE · OVERDUE 둘 다 막고, 응답이 둘을 구분한다
        User b = new User(); b.coins(1000);
        UUID parcel = parcel("SMALL_GARAGE", 1500);
        UUID house = UUID.fromString(b.call("POST", "/loans/mortgage", key(), Map.of("parcelId", parcel, "loanAmount", 500), 201).path("propertyId").asText());
        var active = b.sell(house, key(), 409);
        assertThat(active.path("code").asText()).isEqualTo("PROPERTY_COLLATERALIZED");
        assertThat(active.path("details").path("loans").get(0).path("status").asText()).isEqualTo("ACTIVE");
        db.sql("UPDATE loans SET created_at=now()-interval '20 days', due_at=now()-interval '1 day', foreclose_at=now()+interval '6 days' WHERE collateral_asset_id=?").param(house).update();
        var overdue = b.sell(house, key(), 409);
        assertThat(overdue.path("details").path("loans").get(0).path("status").asText()).isEqualTo("OVERDUE");
        assertThat(item(b.mine(), house).path("sellBlockers").get(0).path("details").path("loanStatus").asText()).isEqualTo("OVERDUE");
        assertThat(count("SELECT count(*) FROM asset_transfers WHERE asset_id=? AND transfer_type='SALE'", house)).isZero();
    }

    @Test void sale_settles_unclaimed_income_and_zero_payout_sale_touches_no_wallet() throws Exception {
        User u = new User(); u.coins(10_000);
        clock.set(Instant.parse("2026-01-01T00:00:00Z"));
        UUID shop = u.own(parcel("APARTMENT", 8000));
        clock.plusSeconds(3 * 60 + 10);
        var sold = u.sell(shop, key(), 200);
        assertThat(sold.path("settledIncome").asLong()).isEqualTo(75);
        assertThat(sold.path("payout").asLong()).isEqualTo(7200 - 400);
        var legs = db.sql("SELECT reason_type, amount, leg_type FROM coin_transactions WHERE business_operation_id=?::uuid ORDER BY reason_type")
                .param(sold.path("operationId").asText()).query((rs, i) -> rs.getString(1) + ":" + rs.getLong(2) + ":" + rs.getString(3)).list();
        assertThat(legs).containsExactly("PROPERTY_INCOME:75:INCOME_CREDIT", "PROPERTY_SELL:6800:PRIMARY");
        assertThat(u.balance()).isEqualTo(2000 + 75 + 6800);

        db.sql("UPDATE property_class_configs SET sell_rate_bp=500, sell_fee_bp=500 WHERE property_class='SMALL_GARAGE'").update();
        try {
            UUID garage = u.own(parcel("SMALL_GARAGE", 1000));
            long before = u.balance();
            long ledger = count("SELECT count(*) FROM coin_transactions WHERE player_id=?", u.player);
            assertThat(item(u.mine(), garage).path("sellQuote").path("payout").asLong()).isZero();
            var free = u.sell(garage, key(), 200);
            assertThat(free.path("payout").asLong()).isZero();
            assertThat(u.balance()).isEqualTo(before);
            assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?", u.player)).isEqualTo(ledger);
            assertThat(count("SELECT count(*) FROM property_instances WHERE owned_asset_id=? AND released_at IS NOT NULL", garage)).isEqualTo(1);
            assertThat(count("SELECT count(*) FROM asset_transfers WHERE asset_id=? AND transfer_type='SALE'", garage)).isEqualTo(1);
        } finally {
            db.sql("UPDATE property_class_configs SET sell_rate_bp=9000, sell_fee_bp=500 WHERE property_class='SMALL_GARAGE'").update();
        }
    }

    @Test void sale_keeps_bought_furniture_and_drops_presence_and_layout() throws Exception {
        User u = new User(); u.coins(10_000);
        UUID p = parcel("SMALL_GARAGE", 1000);
        db.sql("UPDATE property_parcels SET furniture_allowance='{\"birch_stump_stool\":1}'::jsonb WHERE id=?").param(p).update();
        var bought = u.buy(p, 201);
        UUID house = UUID.fromString(bought.path("propertyId").asText());
        String space = bought.path("spaceId").asText();
        u.call("POST", "/furniture/glass_terrarium/purchase", key(), null, 201);
        u.call("POST", "/spaces/" + space + "/enter", null, Map.of("returnPosition", Map.of("x", 1, "z", 2, "ry", 0)), 200);
        u.call("PUT", "/spaces/" + space + "/placements", null, Map.of("layoutVersion", 0, "items", List.of(Map.of("itemId", "birch_stump_stool", "x", 0, "z", 0, "rot", 0))), 200);
        u.sell(house, key(), 200);
        assertThat(count("SELECT count(*) FROM placed_assets WHERE space_id=?::uuid", space)).isZero();
        assertThat(count("SELECT count(*) FROM player_space_presence WHERE player_id=?", u.player)).isZero();
        assertThat(count("SELECT count(*) FROM inventory_stacks s JOIN item_definitions d ON d.id=s.item_definition_id WHERE s.player_id=? AND d.code='MVP5_FURNITURE_glass_terrarium' AND s.quantity=1", u.player)).isEqualTo(1);
    }

    @Test void sale_races_with_claiming() throws Exception {
        User u = new User(); u.coins(20_000);
        clock.set(Instant.parse("2026-02-01T00:00:00Z"));
        UUID shop = u.own(parcel("APARTMENT", 8000));
        clock.plusSeconds(2 * 60);
        long before = income(u.player);
        var claimVsSell = race(List.<Callable<Integer>>of(
                () -> u.send("POST", "/me/properties/" + shop + "/claim-income", key(), null).statusCode(),
                () -> u.send("POST", "/me/properties/" + shop + "/sell", key(), null).statusCode()));
        assertThat(claimVsSell).doesNotContain(500).contains(200);
        assertThat(income(u.player) - before).as("두 시간 수익은 정확히 한 번").isEqualTo(50);
        assertThat(count("SELECT count(*) FROM asset_transfers WHERE asset_id=? AND transfer_type='SALE'", shop)).isEqualTo(1);
    }

    // --- 수익 ----------------------------------------------------------------

    @Test void income_pays_whole_minutes_only_up_to_the_cap() throws Exception {
        User u = new User(); u.coins(10_000);
        clock.set(Instant.parse("2026-03-01T00:00:00Z"));
        UUID shop = u.own(parcel("APARTMENT", 8000)); // 순 25/분
        Instant start = cursor(shop);
        assertThat(start).isEqualTo(clock.now());

        clock.plusSeconds(59);
        var none = u.claim(shop, key(), 200);
        assertThat(none.path("claimedIncome").asLong()).isZero();
        assertThat(cursor(shop)).isEqualTo(start);
        assertThat(income(u.player)).isZero();

        clock.plusSeconds(1);
        var minute = u.claim(shop, "minute", 200);
        assertThat(minute.path("claimedIncome").asLong()).isEqualTo(25);
        assertThat(u.claim(shop, "minute", 200)).isEqualTo(minute);
        assertThat(cursor(shop)).isEqualTo(start.plusSeconds(60));

        clock.plusSeconds(30 * 60 + 20);
        assertThat(item(u.mine(), shop).path("claimableIncome").asLong()).isEqualTo(600);
        var capped = u.claim(shop, key(), 200);
        assertThat(capped.path("claimedIncome").asLong()).isEqualTo(24 * 25);
        assertThat(cursor(shop)).as("cap 초과 시간은 버린다").isEqualTo(clock.now());
        assertThat(income(u.player)).isEqualTo(625);
        assertThat(u.balance()).isEqualTo(2000 + 625);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='PROPERTY_INCOME'", u.player)).isEqualTo(2);
    }

    @Test void full_income_mails_the_owner_once_per_cursor() throws Exception {
        User u = new User(); u.coins(10_000);
        clock.set(Instant.parse("2026-03-03T00:00:00Z"));
        UUID shop = u.own(parcel("APARTMENT", 8000)); // 순 25/분 · 24분까지 쌓임
        String sql = "SELECT count(*) FROM player_mail WHERE player_id=? AND kind='PROPERTY_INCOME_FULL' AND data->>'propertyId'=?";
        clock.plusSeconds(23 * 60);
        incomeMail.check();
        assertThat(count(sql, u.player, shop.toString())).as("아직 덜 참").isZero();
        clock.plusSeconds(60);
        incomeMail.check();
        incomeMail.check();
        assertThat(count(sql, u.player, shop.toString())).as("가득 차면 한 번만").isEqualTo(1);
        assertThat(db.sql("SELECT data->>'amount' FROM player_mail WHERE player_id=? AND kind='PROPERTY_INCOME_FULL'").param(u.player).query(String.class).single()).isEqualTo("600");
        // 받은 뒤 다시 가득 차면 또 옴
        u.claim(shop, key(), 200);
        clock.plusSeconds(24 * 60);
        incomeMail.check();
        assertThat(count(sql, u.player, shop.toString())).isEqualTo(2);
    }

    @Test void zero_net_income_moves_only_the_cursor() throws Exception {
        User u = new User(); u.coins(5000);
        clock.set(Instant.parse("2026-03-05T00:00:00Z"));
        UUID garage = u.own(parcel("SMALL_GARAGE", 1000));
        long ledger = count("SELECT count(*) FROM coin_transactions WHERE player_id=?", u.player), balance = u.balance();
        clock.plusSeconds(3 * 60 + 5);
        var r = u.claim(garage, key(), 200);
        assertThat(r.path("claimedIncome").asLong()).isZero();
        assertThat(r.path("wholeMinutes").asLong()).isEqualTo(3);
        assertThat(cursor(garage)).isEqualTo(Instant.parse("2026-03-05T00:03:00Z"));
        assertThat(u.balance()).isEqualTo(balance);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?", u.player)).isEqualTo(ledger);
    }

    @Test void many_short_claims_equal_one_long_claim_and_parallel_keys_pay_once() throws Exception {
        User u = new User(); u.coins(10_000);
        clock.set(Instant.parse("2026-04-01T00:00:00Z"));
        UUID many = u.own(parcel("WORKSHOP", 3000)), once = u.own(parcel("WORKSHOP", 3000));
        long fromMany = 0;
        for (int i = 0; i < 60; i++) {
            clock.plusSeconds(1);
            fromMany += u.claim(many, key(), 200).path("claimedIncome").asLong();
        }
        long fromOnce = u.claim(once, key(), 200).path("claimedIncome").asLong();
        assertThat(fromMany).isEqualTo(fromOnce).isEqualTo(6);
        assertThat(cursor(many)).isEqualTo(cursor(once));

        clock.plusSeconds(5 * 60);
        var paid = race(List.<Callable<Long>>of(
                () -> u.claim(many, "p1", 200).path("claimedIncome").asLong(),
                () -> u.claim(many, "p2", 200).path("claimedIncome").asLong(),
                () -> u.claim(many, "p3", 200).path("claimedIncome").asLong()));
        assertThat(paid.stream().mapToLong(Long::longValue).sum()).isEqualTo(30);
        assertThat(paid).containsOnlyOnce(30L);
    }

    @Test void suspended_time_earns_nothing_and_suspended_sale_settles_zero() throws Exception {
        User u = new User(); u.coins(10_000);
        clock.set(Instant.parse("2026-05-01T00:00:00Z"));
        UUID shop = u.own(parcel("APARTMENT", 8000));
        clock.plusSeconds(2 * 60);
        economy.suspend(shop); // 그때까지 2분은 정산
        assertThat(income(u.player)).isEqualTo(50);
        clock.plusSeconds(5 * 60);
        assertThat(u.claim(shop, key(), 200).path("claimedIncome").asLong()).isZero();
        assertThat(item(u.mine(), shop).path("claimableIncome").asLong()).isZero();
        economy.reactivate(shop);
        assertThat(cursor(shop)).isEqualTo(clock.now());
        clock.plusSeconds(60);
        assertThat(u.claim(shop, key(), 200).path("claimedIncome").asLong()).as("중지 기간 수익 없음").isEqualTo(25);

        clock.plusSeconds(4 * 60);
        economy.suspend(shop);
        clock.plusSeconds(4 * 60);
        var sold = u.sell(shop, key(), 200);
        assertThat(sold.path("settledIncome").asLong()).isZero();
        assertThat(income(u.player)).isEqualTo(50 + 25 + 100);
    }

    @Test void resale_then_rebuy_starts_a_new_instance_with_a_fresh_cursor() throws Exception {
        User u = new User(); u.coins(20_000);
        clock.set(Instant.parse("2026-06-01T00:00:00Z"));
        UUID p = parcel("APARTMENT", 8000);
        UUID first = u.own(p);
        u.sell(first, key(), 200);
        clock.plusSeconds(24 * 60);
        UUID second = u.own(p);
        assertThat(second).isNotEqualTo(first);
        assertThat(count("SELECT count(*) FROM property_instances WHERE parcel_id=?", p)).isEqualTo(2);
        assertThat(cursor(second)).isEqualTo(clock.now());
        assertThat(u.claim(second, key(), 200).path("claimedIncome").asLong()).isZero();
        assertThat(item(u.mine(), second).path("incomeCalculatedAt").asText()).isEqualTo(clock.now().toString());
    }

    // --- 압류 ----------------------------------------------------------------

    void dueForForeclosure(UUID house) {
        db.sql("UPDATE loans SET created_at=now()-interval '30 days', due_at=now()-interval '8 days', foreclose_at=now()-interval '1 day' WHERE collateral_asset_id=?")
                .param(house).update();
    }

    @Test void foreclosure_keeps_vehicles_and_selection_and_settles_income() throws Exception {
        User u = new User(); u.coins(1000);
        clock.set(Instant.parse("2026-07-01T00:00:00Z"));
        UUID p = parcel("WORKSHOP", 3000);
        UUID house = UUID.fromString(u.call("POST", "/loans/mortgage", key(), Map.of("parcelId", p, "loanAmount", 2000), 201).path("propertyId").asText());
        UUID a = vehicle(u.player, "ACTIVE"), b = vehicle(u.player, "ACTIVE");
        UUID world = db.sql("SELECT id FROM worlds WHERE code='seoul-island'").query(UUID.class).single();
        db.sql("INSERT INTO player_vehicle_selections(player_id,world_id,vehicle_asset_id) VALUES(?,?,?)").params(u.player, world, a).update();
        clock.plusSeconds(3 * 60);
        dueForForeclosure(house);

        var done = loans.forecloseDue().stream().filter(f -> f.player().equals(u.player)).toList();
        assertThat(done).hasSize(1);
        assertThat(done.get(0).settledIncome()).isEqualTo(18);
        assertThat(income(u.player)).isEqualTo(18);
        assertThat(count("SELECT count(*) FROM owned_assets WHERE id IN (?,?) AND owner_player_id=? AND lifecycle_status='ACTIVE'", a, b, u.player)).isEqualTo(2);
        assertThat(count("SELECT count(*) FROM player_vehicle_selections WHERE player_id=? AND vehicle_asset_id=?", u.player, a)).isEqualTo(1);
    }

    @Test void repay_sell_and_foreclose_race_without_deadlock_or_double_close() throws Exception {
        for (int round = 0; round < 3; round++) {
            User u = new User(); u.coins(1000);
            UUID p = parcel("SMALL_GARAGE", 1500);
            var bought = u.call("POST", "/loans/mortgage", key(), Map.of("parcelId", p, "loanAmount", 600), 201);
            UUID house = UUID.fromString(bought.path("propertyId").asText());
            String loan = bought.path("loan").path("loanId").asText();
            u.coins(5000);
            dueForForeclosure(house);
            var results = race(List.<Callable<Object>>of(
                    () -> u.send("POST", "/loans/" + loan + "/repayments", key(), Map.of("amount", 100_000)).statusCode(),
                    () -> u.send("POST", "/me/properties/" + house + "/sell", key(), null).statusCode(),
                    () -> loans.forecloseDue().size()));
            assertThat(results).doesNotContain(500);
            assertThat(count("SELECT count(*) FROM property_instances WHERE owned_asset_id=? AND released_at IS NOT NULL", house)).isLessThanOrEqualTo(1);
            String status = db.sql("SELECT status FROM loans WHERE id=?::uuid").param(loan).query(String.class).single();
            long sales = count("SELECT count(*) FROM asset_transfers WHERE asset_id=? AND transfer_type='SALE'", house);
            long sellLedger = count("SELECT count(*) FROM coin_transactions WHERE reason_id=? AND reason_type='PROPERTY_SELL'", house);
            String lifecycle = db.sql("SELECT lifecycle_status FROM owned_assets WHERE id=?").param(house).query(String.class).single();
            assertThat(sellLedger).isEqualTo(sales).isLessThanOrEqualTo(1);
            assertThat(status).isIn("PAID", "FORECLOSED");
            if ("FORECLOSED".equals(status)) {
                assertThat(sales).as("압류된 집은 팔리지 않음").isZero();
                assertThat(lifecycle).isEqualTo("BURNED");
            } else {
                // 다 갚은 뒤 팔렸으면 BURNED, 아직 안 팔렸으면 그대로 내 집
                assertThat(lifecycle).isEqualTo(sales == 1 ? "BURNED" : "ACTIVE");
            }
        }
    }

    // --- 11번 4-a: 돈 복사 · 악용 차단 (새 테스트는 모두 끝에 5-3 원장 불변식 확인) ------------------
    // 이 클래스는 기본 설정(app.property.sell-basis=CURRENT). MIN_PURCHASE 쪽은 PropertySellBasisPostgresTest.

    @Test void sell_basis_defaults_to_current_and_keeps_the_old_quote() throws Exception {
        User u = new User(); u.coins(10_000);
        UUID p = parcel("SMALL_GARAGE", 5000);
        UUID house = u.own(p);
        db.sql("UPDATE property_parcels SET base_price=9000 WHERE id=?").param(p).update();
        var q = item(u.mine(), house).path("sellQuote");
        assertThat(q.path("currentPrice").asLong()).isEqualTo(9000);
        assertThat(q.path("purchasePrice").asLong()).isEqualTo(5000);
        assertThat(q.path("basis").asLong()).as("기본 CURRENT = 예전 동작 (지금 값 기준)").isEqualTo(9000);
        assertThat(q.path("payout").asLong()).isEqualTo(7650);
        var sold = u.sell(house, key(), 200);
        assertThat(sold.path("currentPrice").asLong()).isEqualTo(9000);
        assertThat(sold.path("purchasePrice").asLong()).isEqualTo(5000);
        assertThat(sold.path("basis").asLong()).isEqualTo(9000);
        assertThat(sold.path("payout").asLong()).isEqualTo(7650);
        assertThat(u.balance()).isEqualTo(10_000 - 5000 + 7650);
        u.invariant();
    }

    @Test void buy_sell_cycles_only_lose_money() throws Exception {
        User u = new User(); u.coins(10_000);
        UUID p = parcel("SMALL_GARAGE", 5000);
        long last = u.balance();
        for (int i = 0; i < 5; i++) {
            UUID house = u.own(p);
            assertThat(u.sell(house, key(), 200).path("payout").asLong()).isEqualTo(4250);
            long now = u.balance();
            assertThat(now).as("%d번째 사고팔기 뒤 잔액은 줄기만", i + 1).isLessThan(last);
            last = now;
        }
        assertThat(last).isEqualTo(10_000 - 5 * 750);
        assertThat(count("SELECT COALESCE(sum(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type IN ('PROPERTY_BUY','PROPERTY_SELL')", u.player))
                .isEqualTo(-5 * 750);
        u.invariant();
    }

    @Test void cash_and_mortgage_purchase_of_one_parcel_race_once() throws Exception {
        for (int round = 0; round < 3; round++) {
            User cash = new User(), mortgaged = new User(); cash.coins(10_000); mortgaged.coins(2000);
            UUID p = parcel("SMALL_GARAGE", 5000);
            var statuses = race(List.<Callable<Integer>>of(
                    () -> cash.send("POST", "/property-parcels/" + p + "/purchase", key(), null).statusCode(),
                    () -> mortgaged.send("POST", "/loans/mortgage", key(), Map.of("parcelId", p, "loanAmount", 3500)).statusCode()));
            assertThat(statuses).as("round %d", round).containsExactlyInAnyOrder(201, 409);
            assertThat(count("SELECT count(*) FROM property_instances WHERE parcel_id=? AND released_at IS NULL", p)).isEqualTo(1);
            User loser = statuses.get(0) == 201 ? mortgaged : cash;
            assertThat(loser.balance()).as("진 쪽 잔액 그대로").isEqualTo(loser == cash ? 10_000 : 2000);
            assertThat(count("SELECT count(*) FROM loans WHERE player_id=?", loser.player)).isZero();
            assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type IN ('PROPERTY_BUY','LOAN_DISBURSE')", loser.player)).isZero();
            assertThat(count("SELECT count(*) FROM business_operations WHERE actor_player_id=? AND operation_type IN ('PROPERTY_BUY','LOAN_MORTGAGE')", loser.player)).isZero();
            assertThat(count("SELECT count(*) FROM owned_assets WHERE owner_player_id=? AND asset_type='PROPERTY'", loser.player)).isZero();
            cash.invariant();
            mortgaged.invariant();
        }
    }

    @Test void repay_then_sell_loses_fee_and_interest() throws Exception {
        User u = new User(); u.coins(6000);
        var bought = u.call("POST", "/loans/mortgage", key(), Map.of("parcelId", parcel("SMALL_GARAGE", 5000), "loanAmount", 3500), 201);
        UUID house = UUID.fromString(bought.path("propertyId").asText());
        String loan = bought.path("loan").path("loanId").asText();
        assertThat(u.sell(house, key(), 409).path("code").asText()).isEqualTo("PROPERTY_COLLATERALIZED");
        // 하루 지난 것처럼 (이자 1% = 35)
        db.sql("UPDATE loans SET created_at=created_at - interval '1 day', accrued_until=accrued_until - interval '1 day' WHERE id=?::uuid").param(loan).update();
        var repaid = u.call("POST", "/loans/" + loan + "/repayments", key(), Map.of("amount", 100_000), 201);
        assertThat(repaid.path("interestPaid").asLong()).isEqualTo(35);
        assertThat(repaid.path("paid").asLong()).isEqualTo(3535);
        assertThat(u.sell(house, key(), 200).path("payout").asLong()).isEqualTo(4250);
        // 순손익 = 산 값 −5,000 + 대출 3,500 − 상환 3,535 + 판매 4,250 = −(수수료 15% 750 + 이자 35)
        assertThat(u.balance()).isEqualTo(6000 - (750 + 35));
        u.invariant();
    }

    @Test void strangers_cannot_sell_cash_loan_build_or_expand_my_home() throws Exception {
        User owner = new User(), stranger = new User(); owner.coins(20_000); stranger.coins(1000);
        UUID house = owner.own(parcel("SMALL_GARAGE", 1500));
        UUID home = UUID.fromString(owner.call("POST", "/home-sites/purchase", key(), Map.of("roof", "pink", "wall", "cream"), 201).path("propertyId").asText());
        owner.mark = LedgerInvariant.mark(db, owner.player);
        long ownerBalance = owner.balance(), strangerBalance = stranger.balance();
        String ledger = "SELECT count(*) FROM coin_transactions WHERE player_id=?";
        long ownerTx = count(ledger, owner.player), strangerTx = count(ledger, stranger.player);

        assertThat(stranger.sell(house, key(), 404).path("code").asText()).isEqualTo("PROPERTY_NOT_OWNED");
        assertThat(stranger.call("POST", "/loans/cash", key(), Map.of("propertyId", house, "amount", 100), 404).path("code").asText()).isEqualTo("PROPERTY_NOT_FOUND");
        assertThat(stranger.call("POST", "/me/properties/" + home + "/home-expansion", key(), Map.of("level", 2), 404).path("code").asText()).isEqualTo("PROPERTY_NOT_OWNED");
        assertThat(stranger.call("POST", "/me/properties/" + house + "/build", key(), Map.of("templateCode", "GARAGE"), 404).path("code").asText()).isEqualTo("PROPERTY_NOT_FOUND");
        assertThat(stranger.claim(house, key(), 404).path("code").asText()).isEqualTo("PROPERTY_NOT_OWNED");
        // 본문에 실행자 · 가격 · 금액을 끼워 넣어도 받지 않는다
        stranger.call("POST", "/loans/cash", key(), Map.of("propertyId", house, "amount", 100, "playerId", owner.player.toString()), 400);
        stranger.call("POST", "/me/properties/" + house + "/sell", key(), Map.of("ownerPlayerId", stranger.player.toString(), "payout", 99_999), 400);
        owner.call("POST", "/me/properties/" + house + "/sell", key(), Map.of("price", 99_999), 400);
        owner.call("POST", "/property-parcels/" + parcel("SMALL_GARAGE", 1500) + "/purchase", key(), Map.of("price", 1), 400);
        owner.call("POST", "/me/properties/" + home + "/home-expansion", key(), Map.of("level", 2, "price", 1), 400);
        owner.call("POST", "/loans/cash", key(), Map.of("propertyId", house, "amount", -100), 400);

        assertThat(owner.balance()).isEqualTo(ownerBalance);
        assertThat(stranger.balance()).isEqualTo(strangerBalance);
        assertThat(count(ledger, owner.player)).isEqualTo(ownerTx);
        assertThat(count(ledger, stranger.player)).isEqualTo(strangerTx);
        assertThat(count("SELECT count(*) FROM loans WHERE player_id IN (?,?)", owner.player, stranger.player)).isZero();
        assertThat(count("SELECT count(*) FROM owned_assets WHERE id IN (?,?) AND owner_player_id=? AND lifecycle_status='ACTIVE'", house, home, owner.player)).isEqualTo(2);
        assertThat(count("SELECT home_level FROM space_instances WHERE property_asset_id=?", home)).isEqualTo(1);
        owner.invariant();
        stranger.invariant();
    }

    /** DB 로 바로 준 보유 부동산 (구매 경로가 없는 등급도 담보로 시험). */
    UUID held(UUID owner, String propertyClass, long price) {
        UUID parcel = UUID.randomUUID(), asset = UUID.randomUUID();
        boolean land = propertyClass.equals("LAND"), farmland = propertyClass.equals("FARMLAND");
        boolean unit = propertyClass.equals("APARTMENT") || propertyClass.equals("OFFICETEL");
        db.sql("INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,development_stage,exterior_style,building_code,unit_label,area_m2,soil_type,water_supply) VALUES(?,?,?,'종로구','STUDIO',?,?,3000,?,?,?,?,24,'양토','급수대')")
                .params(parcel, "X-" + parcel.toString().substring(0, 8), "담보 " + propertyClass, propertyClass, price, land || farmland ? "LAND" : "BUILT",
                        land ? "LAND" : farmland ? "FARM_GARDEN" : propertyClass.equals("FARM") ? "FARM" : "HANOK", unit ? parcel.toString() : null, unit ? "101호" : null).update();
        db.sql("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES(?,'PROPERTY',?,'ACTIVE')").params(asset, owner).update();
        db.sql("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price) VALUES(?,?,'STUDIO',?)").params(asset, parcel, price).update();
        db.sql("INSERT INTO space_instances(id,property_asset_id) VALUES(?,?)").params(UUID.randomUUID(), asset).update();
        return asset;
    }

    @Test void max_cash_borrowing_is_below_purchase_price_for_every_class() throws Exception {
        var classes = db.sql("SELECT property_class FROM property_class_configs ORDER BY property_class").query(String.class).list();
        assertThat(classes).contains("FARM", "OFFICETEL", "APARTMENT", "HOME", "LAND");
        for (String cls : classes) {
            // 등급 대표 값: 카탈로그에서 가장 싼 매물 (일부러 압류당하기에 가장 유리한 쪽)
            long price = db.sql("SELECT COALESCE(min(base_price), 500) FROM property_parcels WHERE property_class=? AND base_price > 0").param(cls).query(Long.class).single();
            User u = new User(); u.coins(0);
            UUID house = held(u.player, cls, price);
            long borrowed = 0; int taken = 0;
            while (taken < 3) {
                long limit = 0;
                for (JsonNode c : u.call("GET", "/loans", null, null, 200).path("collateral"))
                    if (c.path("propertyId").asText().equals(house.toString())) limit = c.path("cashLimit").asLong();
                if (limit < 10) break;
                u.call("POST", "/loans/cash", key(), Map.of("propertyId", house, "amount", limit), 201);
                borrowed += limit; taken++;
            }
            assertThat(borrowed).as("%s (%d냥): 빌린 총액 < 산 값 → 일부러 압류당하면 손해", cls, price).isLessThan(price).isLessThanOrEqualTo(price * 70 / 100);
            var more = u.send("POST", "/loans/cash", key(), Map.of("propertyId", house, "amount", 10));
            assertThat(more.statusCode()).as("%s 더 빌리기: %s", cls, more.body()).isIn(409, 422);
            assertThat(more.body()).containsAnyOf("LOAN_LIMIT", "TOO_MANY_LOANS");
            u.invariant();
        }
    }

    // --- 조회 비용 ---------------------------------------------------------------

    @Test void my_properties_cost_a_fixed_number_of_queries() throws Exception {
        User small = new User(); small.coins(100_000);
        small.own(parcel("WORKSHOP", 100));
        vehicle(small.player, "ACTIVE");
        User big = new User(); big.coins(100_000);
        var houses = new ArrayList<UUID>();
        for (int i = 0; i < 5; i++) houses.add(big.own(parcel("WORKSHOP", 100)));
        for (int i = 0; i < 12; i++) vehicle(big.player, "ACTIVE");
        long one = statements(() -> economy.mine(small.account)), five = statements(() -> economy.mine(big.account));
        assertThat(five).as("부동산 1채: %d, 5채·차 12대: %d", one, five).isEqualTo(one);
        long listOne = statements(() -> economy.parcels(small.account)), listBig = statements(() -> economy.parcels(big.account));
        assertThat(listBig).isEqualTo(listOne);
    }

    long statements(Runnable call) {
        STATEMENTS.set(new AtomicLong());
        try { call.run(); return STATEMENTS.get().get(); }
        finally { STATEMENTS.remove(); }
    }

    @Test void aggregation_queries_can_use_their_indexes() {
        new TransactionTemplate(txManager).executeWithoutResult(s -> {
            db.sql("SET LOCAL enable_seqscan = off").update();
            String live = String.join("\n", db.sql("""
                EXPLAIN SELECT count(*) FROM owned_assets WHERE owner_player_id=? AND asset_type='VEHICLE'
                AND lifecycle_status IN ('PENDING','ACTIVE','SUSPENDED')
                """).param(UUID.randomUUID()).query(String.class).list());
            assertThat(live).contains("ix_owned_assets_owner");
            String held = String.join("\n", db.sql("""
                EXPLAIN SELECT count(*) FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status IN ('ACTIVE','SUSPENDED')
                """).param(UUID.randomUUID()).query(String.class).list());
            assertThat(held).contains("ix_owned_assets_owner").doesNotContain("Seq Scan");
        });
    }
}
