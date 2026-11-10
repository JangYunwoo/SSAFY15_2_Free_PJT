package com.ssafy.seoulisland.farm;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.random.RandomGenerator;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.event.TransactionalEventListener;

import com.ssafy.seoulisland.property.DbPropertyClock;
import com.ssafy.seoulisland.property.PropertyClock;
import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 텃밭 API 를 실제 HTTP 세션 · PostgreSQL 에서 확인한다 (docs/designs/farming-mvp.md §4 · §7).
 * 성장 시간은 가변 고정 시계로 옮기고, 희귀 판정은 고정 난수로 강제한다. 실제로 기다리지 않는다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test", "local"}) // local: 세션 쿠키를 http 로도 보낸다 (PropertyEconomyPostgresTest 와 같음)
@ContextConfiguration(initializers = PostgresInitializer.class)
@Import(FarmApiTest.Config.class)
class FarmApiTest {
    static final String PASSWORD = "TestPassword123!";

    /** 가변 고정 시계. 정해 두지 않으면 DB 시각. */
    static class TestClock implements PropertyClock {
        final PropertyClock db;
        volatile Instant fixed;
        TestClock(PropertyClock db) { this.db = db; }
        @Override public Instant now() { return fixed != null ? fixed : db.now(); }
    }

    /** 다음 nextInt 결과를 정해 둘 수 있는 난수 (기본은 희귀 안 나옴). */
    static class TestRandom implements RandomGenerator {
        volatile int next = 9_999;
        @Override public long nextLong() { return next; }
        @Override public int nextInt(int bound) { return next; }
    }

    /** 커밋 뒤 받은 수확 이벤트. */
    static class Harvests {
        final List<FarmHarvested> got = new CopyOnWriteArrayList<>();
        @TransactionalEventListener void on(FarmHarvested e) { got.add(e); }
    }

    @TestConfiguration
    static class Config {
        @Bean @Primary TestClock farmTestClock(JdbcClient db) { return new TestClock(new DbPropertyClock(db)); }
        @Bean @Primary TestRandom farmTestRandom() { return new TestRandom(); }
        @Bean Harvests harvests() { return new Harvests(); }
    }

    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    @Autowired TestClock clock;
    @Autowired TestRandom random;
    @Autowired Harvests harvests;

    @AfterEach void reset() { clock.fixed = null; random.next = 9_999; }

    class User {
        final HttpClient http = HttpClient.newBuilder().cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL)).build();
        final String login = "f" + UUID.randomUUID().toString().replace("-", "").substring(0, 18);
        String token; UUID player;
        User() throws Exception {
            csrf();
            call("POST", "/auth/signup", null, Map.of("loginId", login, "password", PASSWORD, "nickname", login.substring(0, 8)), 201);
            csrf();
            player = UUID.fromString(call("POST", "/auth/login", null, Map.of("loginId", login, "password", PASSWORD), 200).path("player").path("id").asString());
            csrf();
        }
        void csrf() throws Exception { token = call("GET", "/auth/csrf", null, null, 200).path("token").asString(); }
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
        /** 기대한 상태 코드와 에러 코드. */
        void fails(String method, String path, Object body, int status, String code) throws Exception {
            assertThat(call(method, path, key(), body, status).path("code").asString()).isEqualTo(code);
        }
        /** 예전에 한 번 수확해 본 주민으로 만든다 (첫 작물 빨리 키우기 대상에서 빠짐 → 평소 단계 시간). */
        void veteran() {
            UUID op = UUID.randomUUID();
            db.sql("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash) VALUES (?,?,'FARM_HARVEST',?,?)")
                .params(op, player, "veteran-" + op, "0".repeat(64)).update();
            db.sql("INSERT INTO item_definitions(code,name,item_type,base_price,stackable,tradable) VALUES('CROP_TOMATO','토마토','RESOURCE',95,TRUE,FALSE) ON CONFLICT(code) DO NOTHING").update();
            db.sql("""
                INSERT INTO item_transactions(player_id,item_definition_id,quantity_delta,reason_type,reason_id,business_operation_id)
                SELECT ?,id,1,'FARM_HARVEST',?,? FROM item_definitions WHERE code='CROP_TOMATO'
                """).params(player, op, op).update();
        }
        void coins(long c) { db.sql("UPDATE players SET coin_balance=? WHERE id=?").params(c, player).update(); }
        long balance() { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single(); }
        UUID buyFarm() throws Exception {
            return UUID.fromString(call("POST", "/property-parcels/" + farmParcel() + "/purchase", key(), null, 201).path("propertyId").asString());
        }
        JsonNode farms() throws Exception { return call("GET", "/me/farms", null, null, 200); }
        JsonNode farm(UUID id) throws Exception {
            for (JsonNode f : farms().path("farms")) if (f.path("farmId").asString().equals(id.toString())) return f;
            return null;
        }
        JsonNode plot(UUID farm, int slot) throws Exception { return farm(farm).path("plots").get(slot); }
        JsonNode seeds(String crop, int qty, int expected) throws Exception { return call("POST", "/me/farm-shop/seeds", key(), Map.of("cropCode", crop, "quantity", qty), expected); }
        JsonNode plant(UUID farm, int slot, String crop, int expected) throws Exception { return call("POST", "/me/farms/" + farm + "/plots/" + slot + "/plant", key(), Map.of("cropCode", crop), expected); }
        JsonNode water(UUID farm, int slot, int expected) throws Exception { return call("POST", "/me/farms/" + farm + "/plots/" + slot + "/water", key(), null, expected); }
        JsonNode harvest(UUID farm, int slot, String key, int expected) throws Exception { return call("POST", "/me/farms/" + farm + "/plots/" + slot + "/harvest", key, null, expected); }
        int held(String item) throws Exception { return farms().path("inventory").path(item).asInt(); }
        JsonNode claim(String key, int expected) throws Exception { return call("POST", "/me/farm-lots", key, null, expected); }
        JsonNode floor(int floor) throws Exception { return call("GET", "/me/farm-lots?floor=" + floor, null, null, 200); }
    }

    static String key() { return UUID.randomUUID().toString(); }

    /** 이 테스트만 쓰는 농지 필지 (시드 농장섬 필지 8개를 다른 테스트와 다투지 않게). */
    UUID farmParcel() {
        UUID id = UUID.randomUUID();
        db.sql("""
            INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,development_stage,exterior_style,furniture_allowance)
            VALUES(?,?,?,'농장섬','STUDIO','FARM',500,4000,'BUILT','FARM','{}'::jsonb)
            """).params(id, "T-" + id.toString().substring(0, 8), "테스트 텃밭 " + id.toString().substring(0, 4)).update();
        return id;
    }

    /** 칸 하나를 물 한 번 → 단계 시간의 합만큼 기다려 다 키운다. */
    void grow(User u, UUID farm, int slot, int... stageSeconds) throws Exception {
        u.water(farm, slot, 200);
        for (int s : stageSeconds) clock.fixed = clock.fixed.plusSeconds(s);
    }

    long ledger(UUID player) {
        return db.sql("SELECT COALESCE(sum(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type LIKE 'FARM_%'").param(player).query(Long.class).single();
    }

    @Test
    void the_whole_lettuce_loop_from_buying_land_to_selling_the_harvest() throws Exception {
        var u = new User();
        u.veteran();
        u.coins(1000);
        UUID farm = u.buyFarm();
        assertThat(u.balance()).isEqualTo(500);

        var before = u.farm(farm);
        assertThat(before.path("plotCount").asInt()).as("텃밭 행이 없어도 기본 4칸").isEqualTo(4);
        assertThat(before.path("expandPrice").asLong()).isEqualTo(400);
        assertThat(before.path("plots").get(0).path("cropCode").isNull()).isTrue();
        assertThat(db.sql("SELECT count(*) FROM farm_instances WHERE owned_asset_id=?").param(farm).query(Long.class).single())
            .as("조회만으로는 아무것도 쓰지 않음").isZero();

        var bought = u.seeds("LETTUCE", 2, 200);
        assertThat(bought.path("price").asLong()).isEqualTo(40);
        assertThat(bought.path("coinBalance").asLong()).isEqualTo(460);
        assertThat(u.held("SEED_LETTUCE")).isEqualTo(2);

        clock.fixed = Instant.parse("2026-10-22T03:00:00Z");
        u.plant(farm, 0, "LETTUCE", 200);
        assertThat(u.held("SEED_LETTUCE")).isEqualTo(1);
        assertThat(u.plot(farm, 0).path("needsWater").asBoolean()).isTrue();

        u.water(farm, 0, 200);
        var growing = u.plot(farm, 0);
        assertThat(growing.path("needsWater").asBoolean()).isFalse();
        assertThat(growing.path("readyAt").asString()).as("다음 단계").isEqualTo("2026-10-22T03:02:00Z");
        assertThat(growing.path("harvestAt").asString()).as("물 한 번으로 다 자라는 시각").isEqualTo("2026-10-22T03:09:00Z");
        clock.fixed = clock.fixed.plusSeconds(120);
        var second = u.plot(farm, 0);
        assertThat(second.path("stage").asInt()).isEqualTo(1);
        assertThat(second.path("needsWater").asBoolean()).as("다음 단계도 물 없이 자람").isFalse();
        u.fails("POST", "/me/farms/" + farm + "/plots/0/water", null, 409, "FARM_WATER_NOT_NEEDED");
        clock.fixed = clock.fixed.plusSeconds(180 + 240);
        var ripe = u.plot(farm, 0);
        assertThat(ripe.path("stage").asInt()).isEqualTo(3);
        assertThat(ripe.path("harvestable").asBoolean()).isTrue();

        var got = u.harvest(farm, 0, key(), 200);
        assertThat(got.path("rare").asBoolean()).isFalse();
        assertThat(got.path("harvested").get(0).path("itemCode").asString()).isEqualTo("CROP_LETTUCE");
        assertThat(u.plot(farm, 0).path("cropCode").isNull()).as("수확하면 빈 칸").isTrue();
        assertThat(u.held("CROP_LETTUCE")).isEqualTo(1);

        var sold = u.call("POST", "/me/farm-shop/crops/sell", key(), Map.of("itemCode", "CROP_LETTUCE", "quantity", 1), 200);
        assertThat(sold.path("amount").asLong()).isEqualTo(45);
        assertThat(u.balance()).isEqualTo(505);
        assertThat(ledger(u.player)).as("농사 원장 합계 == 씨앗 −40 + 판매 +45").isEqualTo(5);
        assertThat(db.sql("SELECT count(*) FROM item_transactions t JOIN item_definitions d ON d.id=t.item_definition_id WHERE t.player_id=? AND d.code LIKE '%LETTUCE'")
            .param(u.player).query(Long.class).single()).as("씨앗 +2 · 심기 −1 · 수확 +1 · 판매 −1").isEqualTo(4);
        assertThat(harvests.got).anySatisfy(e -> {
            assertThat(e.farmId()).isEqualTo(farm);
            assertThat(e.cropCode()).isEqualTo("LETTUCE");
            assertThat(e.rare()).isFalse();
        });
    }

    @Test
    void a_first_ever_crop_is_ripe_30_seconds_after_one_watering_and_the_next_crop_grows_normally() throws Exception {
        var u = new User();
        u.coins(1000);
        UUID farm = u.buyFarm();
        u.seeds("LETTUCE", 3, 200);
        clock.fixed = Instant.parse("2026-10-22T07:00:00Z");
        u.plant(farm, 0, "LETTUCE", 200);
        u.plant(farm, 1, "LETTUCE", 200);

        u.water(farm, 0, 200);
        var quick = u.plot(farm, 0);
        assertThat(quick.path("readyAt").asString()).as("첫 작물은 물 한 번 · 30초").isEqualTo("2026-10-22T07:00:30Z");
        assertThat(quick.path("stage").asInt()).isEqualTo(2);
        u.water(farm, 1, 200);
        assertThat(u.plot(farm, 1).path("readyAt").asString()).as("빨리 자라는 칸은 하나만").isEqualTo("2026-10-22T07:02:00Z");

        clock.fixed = clock.fixed.plusSeconds(30);
        assertThat(u.plot(farm, 0).path("harvestable").asBoolean()).isTrue();
        u.harvest(farm, 0, key(), 200);
        assertThat(u.held("CROP_LETTUCE")).isEqualTo(1);

        u.plant(farm, 0, "LETTUCE", 200);
        u.water(farm, 0, 200);
        assertThat(u.plot(farm, 0).path("readyAt").asString()).as("한 번 수확한 뒤로는 평소 단계 시간")
            .isEqualTo(clock.fixed.plusSeconds(120).toString());
    }

    @Test
    void fertilizer_sales_are_paused_without_moving_coins_or_inventory() throws Exception {
        var u = new User();
        u.coins(1000);
        for (int quantity : new int[] {1, 99}) {
            u.fails("POST", "/me/farm-shop/fertilizer", Map.of("quantity", quantity), 409, "FARM_FERTILIZER_SALE_PAUSED");
        }
        assertThat(u.balance()).isEqualTo(1000);
        assertThat(u.held("FERTILIZER")).isZero();
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='FARM_FERTILIZER_BUY'")
            .param(u.player).query(Long.class).single()).isZero();
        assertThat(db.sql("SELECT count(*) FROM business_operations WHERE actor_player_id=? AND operation_type='FARM_FERTILIZER_BUY'")
            .param(u.player).query(Long.class).single()).isZero();
    }

    @Test
    void existing_fertilizer_ripens_a_planted_crop_at_once() throws Exception {
        var u = new User();
        u.veteran();
        u.coins(1000);
        UUID farm = u.buyFarm();
        u.seeds("STRAWBERRY", 2, 200);
        db.sql("INSERT INTO item_definitions(code,name,item_type,base_price,stackable,tradable) VALUES('FERTILIZER','비료','RESOURCE',20,TRUE,FALSE) ON CONFLICT(code) DO NOTHING").update();
        db.sql("INSERT INTO inventory_stacks(player_id,item_definition_id,quantity) SELECT ?,id,2 FROM item_definitions WHERE code='FERTILIZER'").param(u.player).update();
        assertThat(u.held("FERTILIZER")).isEqualTo(2);

        clock.fixed = Instant.parse("2026-10-22T09:00:00Z");
        u.fails("POST", "/me/farms/" + farm + "/plots/0/fertilize", null, 409, "FARM_FERTILIZER_NOT_NEEDED");
        assertThat(u.held("FERTILIZER")).as("빈 칸이면 비료는 그대로").isEqualTo(2);

        // 물을 준 칸: 45분이 남아 있어도 바로 다 자람
        u.plant(farm, 0, "STRAWBERRY", 200);
        u.water(farm, 0, 200);
        var used = u.call("POST", "/me/farms/" + farm + "/plots/0/fertilize", key(), null, 200);
        assertThat(used.path("inventory").path("FERTILIZER").asInt()).isEqualTo(1);
        var plot = u.plot(farm, 0);
        assertThat(plot.path("harvestable").asBoolean()).as("남은 시간과 상관없이 바로 수확").isTrue();
        assertThat(plot.path("readyAt").isNull()).isTrue();
        u.fails("POST", "/me/farms/" + farm + "/plots/0/fertilize", null, 409, "FARM_FERTILIZER_NOT_NEEDED");
        assertThat(u.held("FERTILIZER")).as("다 자란 칸이면 비료는 그대로").isEqualTo(1);
        u.harvest(farm, 0, key(), 200);
        assertThat(u.held("CROP_STRAWBERRY")).isEqualTo(1);

        // 물 주기 전에 줘도 바로 다 자람
        u.plant(farm, 1, "STRAWBERRY", 200);
        u.call("POST", "/me/farms/" + farm + "/plots/1/fertilize", key(), null, 200);
        assertThat(u.plot(farm, 1).path("harvestable").asBoolean()).isTrue();
        assertThat(u.held("FERTILIZER")).isZero();

        u.fails("POST", "/me/farm-shop/crops/sell", Map.of("itemCode", "FERTILIZER", "quantity", 1), 400, "FARM_ITEM_NOT_SELLABLE");
    }

    @Test
    void a_retried_request_moves_seeds_and_crops_only_once_and_a_reused_key_is_refused() throws Exception {
        var u = new User();
        u.coins(1000);
        UUID farm = u.buyFarm();
        u.seeds("LETTUCE", 1, 200);
        String plantKey = key();
        var first = u.call("POST", "/me/farms/" + farm + "/plots/0/plant", plantKey, Map.of("cropCode", "LETTUCE"), 200);
        var again = u.call("POST", "/me/farms/" + farm + "/plots/0/plant", plantKey, Map.of("cropCode", "LETTUCE"), 200);
        assertThat(again).isEqualTo(first);
        assertThat(u.held("SEED_LETTUCE")).as("더블클릭해도 씨앗 한 개만").isZero();
        assertThat(u.call("POST", "/me/farms/" + farm + "/plots/1/plant", plantKey, Map.of("cropCode", "LETTUCE"), 409).path("code").asString())
            .isEqualTo("IDEMPOTENCY_KEY_REUSED");
    }

    @Test
    void a_forced_rare_strawberry_is_granted_once_even_when_the_harvest_is_retried() throws Exception {
        var u = new User();
        u.veteran();
        u.coins(1000);
        UUID farm = u.buyFarm();
        u.seeds("STRAWBERRY", 1, 200);
        clock.fixed = Instant.parse("2026-10-22T05:00:00Z");
        u.plant(farm, 2, "STRAWBERRY", 200);
        grow(u, farm, 2, 600, 900, 1200);
        random.next = 0; // 0 < 1000bp → 희귀
        String k = key();
        var got = u.harvest(farm, 2, k, 200);
        assertThat(got.path("rare").asBoolean()).isTrue();
        assertThat(got.path("harvested")).hasSize(2);
        random.next = 9_999;
        assertThat(u.harvest(farm, 2, k, 200)).as("같은 키는 저장된 결과 그대로, 다시 굴리지 않음").isEqualTo(got);
        assertThat(u.held("CROP_GOLDEN_STRAWBERRY")).isEqualTo(1);
        assertThat(u.held("CROP_STRAWBERRY")).isEqualTo(1);
        var sold = u.call("POST", "/me/farm-shop/crops/sell", key(), Map.of("itemCode", "CROP_GOLDEN_STRAWBERRY", "quantity", 1), 200);
        assertThat(sold.path("amount").asLong()).isEqualTo(400);
    }

    /** 13번 10장 #4: 요청에 금액 · 가격 · 지급액을 끼우면 400 (서버 값만 씀). 하루 활동 수입 소프트캡은 기본 꺼짐(f02605615) — 6,000 을 넘은 뒤에도 서버 값을 그대로 줌. */
    @Test
    void forged_sale_amounts_are_rejected_and_income_over_6000_is_paid_in_full_while_the_soft_cap_is_off() throws Exception {
        var u = new User();
        db.sql("INSERT INTO item_definitions(code,name,item_type,base_price,stackable,tradable) VALUES('CROP_LETTUCE','상추','RESOURCE',45,TRUE,FALSE) ON CONFLICT(code) DO NOTHING").update();
        db.sql("INSERT INTO inventory_stacks(player_id,item_definition_id,quantity) SELECT ?,id,4 FROM item_definitions WHERE code='CROP_LETTUCE'").param(u.player).update();
        db.sql("UPDATE players SET coin_balance=6000 WHERE id=?").param(u.player).update();
        db.sql("INSERT INTO coin_transactions(player_id,amount,balance_after,reason_type) VALUES (?,6000,6000,'GAME_REWARD')").param(u.player).update();
        u.fails("POST", "/me/farm-shop/crops/sell",
            Map.of("itemCode", "CROP_LETTUCE", "quantity", 2, "amount", 999_999, "price", 999_999, "paidCoins", 999_999), 400, "INVALID_REQUEST");
        assertThat(u.balance()).as("금액 필드를 끼운 요청은 통째로 거절, 아무것도 안 바뀜").isEqualTo(6_000);
        var sold = u.call("POST", "/me/farm-shop/crops/sell", key(), Map.of("itemCode", "CROP_LETTUCE", "quantity", 2), 200);
        assertThat(sold.path("amount").asLong()).as("서버 판매가 45 × 2").isEqualTo(90);
        assertThat(sold.path("paidCoins").asLong()).as("소프트캡 꺼짐: 6,000 넘은 뒤에도 그대로").isEqualTo(90);
        assertThat(u.balance()).isEqualTo(6_090);
        assertThat(u.held("CROP_LETTUCE")).isEqualTo(2);
    }

    @Test
    void every_row_of_the_error_table() throws Exception {
        var u = new User();
        var other = new User();
        u.coins(1000);
        other.coins(1000);
        UUID farm = u.buyFarm();
        UUID theirs = other.buyFarm();
        String p0 = "/me/farms/" + farm + "/plots/0";

        u.fails("POST", "/me/farms/" + theirs + "/plots/0/water", null, 404, "FARM_NOT_OWNED");
        u.fails("POST", "/me/farms/" + UUID.randomUUID() + "/expand", null, 404, "FARM_NOT_OWNED");
        u.fails("POST", "/me/farms/" + farm + "/plots/4/water", null, 404, "FARM_PLOT_NOT_FOUND");
        u.fails("POST", "/me/farms/" + farm + "/plots/-1/water", null, 404, "FARM_PLOT_NOT_FOUND");
        u.fails("POST", p0 + "/plant", Map.of("cropCode", "POTATO"), 400, "UNKNOWN_CROP");
        u.fails("POST", p0 + "/plant", Map.of("cropCode", "LETTUCE"), 422, "INSUFFICIENT_ITEM");
        u.fails("POST", p0 + "/water", null, 409, "FARM_WATER_NOT_NEEDED");
        u.fails("POST", p0 + "/harvest", null, 409, "FARM_NOT_HARVESTABLE");
        u.seeds("LETTUCE", 2, 200);
        u.plant(farm, 0, "LETTUCE", 200);
        u.fails("POST", p0 + "/plant", Map.of("cropCode", "LETTUCE"), 409, "FARM_PLOT_OCCUPIED");
        u.fails("POST", p0 + "/harvest", null, 409, "FARM_NOT_HARVESTABLE");
        u.water(farm, 0, 200);
        u.fails("POST", p0 + "/water", null, 409, "FARM_WATER_NOT_NEEDED");

        u.fails("POST", "/me/farm-shop/seeds", Map.of("cropCode", "LETTUCE", "quantity", 0), 400, "INVALID_QUANTITY");
        u.fails("POST", "/me/farm-shop/seeds", Map.of("cropCode", "LETTUCE", "quantity", 100), 400, "INVALID_QUANTITY");
        u.fails("POST", "/me/farm-shop/seeds", Map.of("cropCode", "POTATO", "quantity", 1), 400, "UNKNOWN_CROP");
        u.fails("POST", "/me/farm-shop/crops/sell", Map.of("itemCode", "SEED_LETTUCE", "quantity", 1), 400, "FARM_ITEM_NOT_SELLABLE");
        u.fails("POST", "/me/farm-shop/crops/sell", Map.of("itemCode", "CROP_LETTUCE", "quantity", 1), 422, "INSUFFICIENT_ITEM");
        u.fails("POST", "/me/farm-shop/seeds", Map.of("cropCode", "LETTUCE", "quantity", 1, "extra", true), 400, "INVALID_REQUEST");
        u.coins(10);
        u.fails("POST", "/me/farm-shop/seeds", Map.of("cropCode", "STRAWBERRY", "quantity", 1), 422, "INSUFFICIENT_COIN");
        assertThat(u.balance()).as("실패한 요청은 냥을 움직이지 않음").isEqualTo(10);
        assertThat(u.send("POST", "/me/farms/" + farm + "/expand", null, null).statusCode()).as("멱등키 필수").isEqualTo(400);
    }

    @Test
    void expanding_costs_400_to_2400_and_stops_at_sixteen_plots() throws Exception {
        var u = new User();
        u.coins(10_000);
        UUID farm = u.buyFarm();
        long[] prices = {400, 800, 1200, 1600, 2000, 2400};
        for (int i = 0; i < prices.length; i++) {
            var r = u.call("POST", "/me/farms/" + farm + "/expand", key(), null, 200);
            assertThat(r.path("price").asLong()).isEqualTo(prices[i]);
            assertThat(r.path("farm").path("plotCount").asInt()).isEqualTo(6 + 2 * i);
        }
        assertThat(u.balance()).isEqualTo(10_000 - 500 - 8400);
        var full = u.farm(farm);
        assertThat(full.path("plots")).hasSize(16);
        assertThat(full.path("expandPrice").isNull()).isTrue();
        u.fails("POST", "/me/farms/" + farm + "/expand", null, 409, "FARM_MAX_PLOTS");
        assertThat(db.sql("SELECT count(*) FROM farm_plots WHERE property_asset_id=?").param(farm).query(Long.class).single()).isEqualTo(16);
        // 넓힌 칸에도 심을 수 있다
        u.seeds("LETTUCE", 1, 200);
        u.plant(farm, 15, "LETTUCE", 200);
    }

    @Test
    void a_sold_farm_disappears_from_my_farms_and_its_rows_stay_behind() throws Exception {
        var u = new User();
        u.coins(1000);
        UUID farm = u.buyFarm();
        u.seeds("LETTUCE", 1, 200);
        u.plant(farm, 0, "LETTUCE", 200);
        u.call("POST", "/me/properties/" + farm + "/sell", key(), null, 200);
        assertThat(u.farm(farm)).as("판 농지는 목록에서 빠짐").isNull();
        u.fails("POST", "/me/farms/" + farm + "/plots/0/water", null, 404, "FARM_NOT_OWNED");
        assertThat(db.sql("SELECT count(*) FROM farm_plots WHERE property_asset_id=? AND crop_code IS NOT NULL").param(farm).query(Long.class).single())
            .as("경제 · 소유권 기록은 지우지 않음").isEqualTo(1);
    }
    // --- 농장 빌딩 (V58) ------------------------------------------------------------

    /** 지금 분양하면 받을 번호: 주인이 없는 가장 아래 번호, 없으면 다음 번호. */
    int nextLot() {
        return db.sql("""
            SELECT COALESCE((SELECT min(fl.lot_no) FROM farm_lots fl
                             WHERE NOT EXISTS (SELECT 1 FROM property_instances pi WHERE pi.parcel_id = fl.parcel_id AND pi.released_at IS NULL)),
                            (SELECT COALESCE(max(lot_no),0)+1 FROM farm_lots))
            """).query(Integer.class).single();
    }

    long lotCount() { return db.sql("SELECT count(*) FROM farm_lots").query(Long.class).single(); }

    @Test
    void claiming_gives_the_lowest_free_lot_and_a_sold_lot_goes_to_the_next_claimer() throws Exception {
        var a = new User();
        var b = new User();
        a.coins(1000);
        b.coins(1000);
        int expected = nextLot();
        String k = key();
        var got = a.claim(k, 201);
        assertThat(got.path("farm").path("lotNo").asInt()).isEqualTo(expected);
        assertThat(got.path("farm").path("floor").asInt()).isEqualTo((expected - 1) / 16 + 1);
        assertThat(got.path("farm").path("plotCount").asInt()).isEqualTo(4);
        assertThat(got.path("price").asLong()).isEqualTo(500);
        assertThat(a.balance()).isEqualTo(500);
        assertThat(a.claim(k, 201)).as("같은 키는 한 번만 분양").isEqualTo(got);
        assertThat(a.balance()).isEqualTo(500);
        UUID farm = UUID.fromString(got.path("farm").path("farmId").asString());
        assertThat(a.farm(farm).path("lotNo").asInt()).as("/me/farms 에도 번호").isEqualTo(expected);

        a.call("POST", "/me/properties/" + farm + "/sell", key(), null, 200);
        var reused = b.claim(key(), 201);
        assertThat(reused.path("farm").path("lotNo").asInt()).as("판 텃밭을 다시 분양").isEqualTo(expected);
        assertThat(reused.path("farm").path("farmId").asString()).as("새 주인은 새 자산").isNotEqualTo(farm.toString());
        assertThat(reused.path("farm").path("plots").get(0).path("cropCode").isNull()).isTrue();
    }

    @Test
    void when_every_lot_is_taken_a_new_lot_is_built_on_the_next_floor() throws Exception {
        int before = db.sql("SELECT COALESCE(max(lot_no),0) FROM farm_lots").query(Integer.class).single();
        JsonNode got = null;
        User owner = null;
        for (int i = 0; i < 40 && (got == null || got.path("farm").path("lotNo").asInt() <= before); i++) {
            owner = new User();
            owner.coins(1000);
            got = owner.claim(key(), 201);
        }
        int lot = got.path("farm").path("lotNo").asInt();
        assertThat(lot).as("빈 칸이 없으면 다음 번호").isEqualTo(before + 1);
        var parcel = db.sql("SELECT pp.parcel_code, pp.name, pp.base_price, pp.property_class FROM farm_lots fl JOIN property_parcels pp ON pp.id = fl.parcel_id WHERE fl.lot_no=?")
            .param(lot).query((rs, i) -> List.of(rs.getString(1), rs.getString(2), rs.getLong(3), rs.getString(4))).single();
        int floor = (lot - 1) / 16 + 1;
        assertThat(parcel).containsExactly("FARMTOWER-%04d".formatted(lot), "농장 빌딩 " + floor + "층 " + ((lot - 1) % 16 + 1) + "번 텃밭", 500L, "FARM");

        var view = owner.floor(floor);
        assertThat(view.path("floors").asInt()).isEqualTo(floor);
        assertThat(view.path("lotsPerFloor").asInt()).isEqualTo(16);
        final User me = owner;
        assertThat(view.path("lots")).anySatisfy(l -> {
            assertThat(l.path("lotNo").asInt()).isEqualTo(lot);
            assertThat(l.path("mine").asBoolean()).isTrue();
            assertThat(l.path("owner").asString()).isEqualTo(me.login.substring(0, 8));
            assertThat(l.path("farm").path("plots")).hasSize(4);
        });
        var stranger = new User();
        assertThat(stranger.floor(floor).path("lots")).anySatisfy(l -> {
            assertThat(l.path("lotNo").asInt()).isEqualTo(lot);
            assertThat(l.path("mine").asBoolean()).isFalse();
        });
        stranger.fails("GET", "/me/farm-lots?floor=0", null, 404, "FARM_FLOOR_NOT_FOUND");
        stranger.fails("GET", "/me/farm-lots?floor=" + (floor + 1), null, 404, "FARM_FLOOR_NOT_FOUND");
    }

    @Test
    void a_lot_whose_parcel_was_retired_is_handed_out_again_on_a_fresh_parcel() throws Exception {
        var a = new User();
        a.coins(1000);
        var got = a.claim(key(), 201);
        int lot = got.path("farm").path("lotNo").asInt();
        UUID farm = UUID.fromString(got.path("farm").path("farmId").asString());
        UUID old = db.sql("SELECT parcel_id FROM farm_lots WHERE lot_no=?").param(lot).query(UUID.class).single();
        a.call("POST", "/me/properties/" + farm + "/sell", key(), null, 200);
        db.sql("UPDATE property_parcels SET sale_status='DISABLED' WHERE id=?").param(old).update(); // 운영자 중지 · V58 섬 매물과 같은 상태
        JsonNode again = null;
        for (int i = 0; i < 40 && (again == null || again.path("farm").path("lotNo").asInt() != lot); i++) {
            var b = new User();
            b.coins(1000);
            again = b.claim(key(), 201);
            assertThat(again.path("farm").path("lotNo").asInt()).as("가장 아래 빈 번호부터").isLessThanOrEqualTo(lot);
        }
        UUID now = db.sql("SELECT parcel_id FROM farm_lots WHERE lot_no=?").param(lot).query(UUID.class).single();
        assertThat(now).as("같은 번호에 새 필지").isNotEqualTo(old);
        assertThat(db.sql("SELECT parcel_code FROM property_parcels WHERE id=?").param(now).query(String.class).single())
            .startsWith("FARMTOWER-%04d".formatted(lot)).isNotEqualTo(db.sql("SELECT parcel_code FROM property_parcels WHERE id=?").param(old).query(String.class).single());
        assertThat(a.call("GET", "/properties", null, null, 200).toString()).as("빌딩 텃밭은 부동산 목록에 한 칸씩 나오지 않음").doesNotContain("FARMTOWER-");
    }

    @Test
    void two_people_claiming_at_once_never_get_the_same_lot() throws Exception {
        var a = new User();
        var b = new User();
        a.coins(1000);
        b.coins(1000);
        var pool = java.util.concurrent.Executors.newFixedThreadPool(2);
        try {
            var fa = pool.submit(() -> a.claim(key(), 201));
            var fb = pool.submit(() -> b.claim(key(), 201));
            int la = fa.get().path("farm").path("lotNo").asInt(), lb = fb.get().path("farm").path("lotNo").asInt();
            assertThat(la).isNotEqualTo(lb);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void a_refused_claim_builds_nothing_and_moves_no_coins() throws Exception {
        var poor = new User();
        poor.coins(100);
        long lots = lotCount();
        poor.fails("POST", "/me/farm-lots", null, 422, "INSUFFICIENT_COIN");
        assertThat(poor.balance()).isEqualTo(100);
        assertThat(lotCount()).as("새로 만든 칸도 함께 되돌림").isEqualTo(lots);

        // 텃밭은 부동산 5개 한도와 따로 한 사람당 하나 (2026-10-26 기획: 더 키우려면 칸 넓히기)
        var rich = new User();
        rich.coins(10_000);
        rich.claim(key(), 201);
        long after = lotCount();
        rich.fails("POST", "/me/farm-lots", null, 409, "FARM_LIMIT_REACHED");
        assertThat(rich.balance()).isEqualTo(10_000 - 500);
        assertThat(rich.farms().path("farms")).hasSize(1);
        assertThat(lotCount()).as("거절된 두 번째 분양은 새 칸을 만들지 않음").isEqualTo(after);
    }

    @Autowired javax.sql.DataSource dataSource;

    /** V20261102144631: 규칙(한 사람당 하나) 전에 여러 개 받은 텃밭은 칸 많은 것만 남기고 환불 · 농장 빌딩 번호는 빈자리 없이 당김 */
    @Test
    void duplicate_farms_keep_the_biggest_refund_the_rest_and_lots_close_up() throws Exception {
        var a = new User();
        a.coins(10_000);
        UUID first = UUID.fromString(a.claim(key(), 201).path("farm").path("farmId").asString());
        a.call("POST", "/me/farms/" + first + "/expand", key(), null, 200); // 6칸 · 400냥
        var b = new User();
        b.coins(10_000);
        UUID second = UUID.fromString(b.claim(key(), 201).path("farm").path("farmId").asString());
        b.call("POST", "/me/farms/" + second + "/expand", key(), null, 200);
        b.call("POST", "/me/farms/" + second + "/expand", key(), null, 200); // 8칸
        var sold = new User();
        sold.coins(10_000);
        UUID soldFarm = UUID.fromString(sold.claim(key(), 201).path("farm").path("farmId").asString());
        var d = new User();
        d.coins(10_000);
        UUID dFarm = UUID.fromString(d.claim(key(), 201).path("farm").path("farmId").asString());
        // 규칙 전에 두 개 받은 주민처럼 (b 의 텃밭을 a 에게) · 판 텃밭처럼 빈 번호 하나
        db.sql("UPDATE owned_assets SET owner_player_id=? WHERE id=?").params(a.player, second).update();
        db.sql("UPDATE property_instances SET released_at=now() WHERE owned_asset_id=?").param(soldFarm).update();
        db.sql("UPDATE owned_assets SET lifecycle_status='BURNED' WHERE id=?").param(soldFarm).update();
        UUID firstParcel = db.sql("SELECT parcel_id FROM property_instances WHERE owned_asset_id=?").param(first).query(UUID.class).single();
        UUID soldParcel = db.sql("SELECT parcel_id FROM property_instances WHERE owned_asset_id=?").param(soldFarm).query(UUID.class).single();
        long before = a.balance();

        String sql = new String(new org.springframework.core.io.ClassPathResource("db/migration/V20261102144631__farm_lots_one_per_player_compact.sql")
                .getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        try (var c = dataSource.getConnection(); var s = c.createStatement()) { s.execute(sql); }

        // 칸 많은 텃밭(8칸)만 남고, 6칸 텃밭은 분양가 500 + 넓히기 400 환불 · 메일
        assertThat(a.farms().path("farms")).hasSize(1);
        assertThat(a.farms().path("farms").get(0).path("farmId").asString()).isEqualTo(second.toString());
        assertThat(a.balance()).isEqualTo(before + 900);
        assertThat(db.sql("SELECT amount FROM coin_transactions WHERE player_id=? AND reason_type='REFUND' AND reason_id=?").params(a.player, first)
                .query(Long.class).single()).isEqualTo(900);
        assertThat(db.sql("SELECT count(*) FROM player_mail WHERE player_id=? AND dedupe_key=?").params(a.player, "farm-dedupe:" + first)
                .query(Long.class).single()).isOne();
        // 번호: 1부터 빈자리 없이 · 모두 주인 있음 · 이름이 새 번호와 맞음
        List<Integer> lots = db.sql("SELECT lot_no FROM farm_lots ORDER BY lot_no").query(Integer.class).list();
        for (int i = 0; i < lots.size(); i++) assertThat(lots.get(i)).isEqualTo(i + 1);
        assertThat(db.sql("""
                SELECT count(*) FROM farm_lots fl WHERE NOT EXISTS (SELECT 1 FROM property_instances pi JOIN owned_assets oa ON oa.id=pi.owned_asset_id
                  WHERE pi.parcel_id=fl.parcel_id AND pi.released_at IS NULL AND oa.lifecycle_status IN ('ACTIVE','SUSPENDED'))
                """).query(Long.class).single()).isZero();
        assertThat(db.sql("""
                SELECT count(*) FROM farm_lots fl JOIN property_parcels pp ON pp.id=fl.parcel_id
                WHERE pp.parcel_code LIKE 'FARMTOWER-%' AND pp.name <> '농장 빌딩 ' || ((fl.lot_no-1)/16+1) || '층 ' || ((fl.lot_no-1)%16+1) || '번 텃밭'
                """).query(Long.class).single()).isZero();
        int dLot = d.farms().path("farms").get(0).path("lotNo").asInt();
        assertThat(dLot).isBetween(1, lots.size());
        assertThat(d.farms().path("farms").get(0).path("farmId").asString()).isEqualTo(dFarm.toString());
        // 정리한 텃밭 · 빈 번호의 필지는 번호에서 빠지고 판매 중지
        for (UUID parcel : List.of(firstParcel, soldParcel)) {
            assertThat(db.sql("SELECT count(*) FROM farm_lots WHERE parcel_id=?").param(parcel).query(Long.class).single()).isZero();
            assertThat(db.sql("SELECT sale_status FROM property_parcels WHERE id=?").param(parcel).query(String.class).single()).isEqualTo("DISABLED");
        }
        // 다음 분양은 맨 뒤 번호
        var next = new User();
        next.coins(10_000);
        assertThat(next.claim(key(), 201).path("farm").path("lotNo").asInt()).isEqualTo(lots.size() + 1);
    }
}
