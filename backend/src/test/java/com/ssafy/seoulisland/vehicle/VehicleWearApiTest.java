package com.ssafy.seoulisland.vehicle;

import static com.ssafy.seoulisland.support.CustomizationFixtures.key;
import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.TestPropertySource;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.CustomizationFixtures;
import com.ssafy.seoulisland.support.CustomizationFixtures.Player;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 차 내구도 · 정비소 · 2대째 등록세 — 플래그를 켠 상태 (13번 5장 · 10장 #9 · 9-4 위조 요청).
 * 실제 HTTP · 세션 · CSRF · PostgreSQL. 지킬 것: 마모는 서버가 판 끝에만 (클라이언트 값 무시), 수리비 · 세금은 서버 값,
 * 남의 차 404, 같은 키 재전송 1번, 동시 수리 잔액 하나치 → 1건 성공 + 422 (500 아님).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@TestPropertySource(properties = { "app.vehicle.wear.enabled=true", "app.vehicle.registration-tax.enabled=true" })
class VehicleWearApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired JdbcClient db;
    @Autowired VehicleWear wear;

    private CustomizationFixtures fx;

    private CustomizationFixtures fx() {
        if (fx == null) fx = new CustomizationFixtures(new ApiClient(port), jdbc);
        return fx;
    }

    private UUID id(Player p) { return UUID.fromString(p.id()); }
    private void coins(Player p, long n) { jdbc.update("UPDATE players SET coin_balance = ? WHERE id = ?::uuid", n, p.id()); }
    private long balance(Player p) { return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?::uuid", Long.class, p.id()); }
    private long count(String sql, Object... args) { return jdbc.queryForObject(sql, Long.class, args); }
    private int durability(UUID car) {
        return jdbc.queryForList("SELECT durability FROM vehicle_durability WHERE owned_asset_id = ?", Integer.class, car).stream()
                .findFirst().orElse(100);
    }
    private void damage(UUID car, int d) {
        jdbc.update("""
                INSERT INTO vehicle_durability(owned_asset_id, durability) VALUES (?, ?)
                ON CONFLICT (owned_asset_id) DO UPDATE SET durability = EXCLUDED.durability
                """, car, d);
    }
    private Res repair(Player p, UUID car, Object body, String k) {
        return fx().call(p, "POST", "/api/v1/me/vehicles/" + car + "/repair", body, k);
    }

    /** 슈퍼카 모델을 산 회원 (첫 차 = 등록세 면제) */
    private Player owner() {
        Player p = fx().newPlayer();
        coins(p, 4_800);
        Res buy = fx().call(p, "POST", "/api/v1/me/vehicle-models/super-italia/purchase", null, key());
        assertThat(buy.status()).as("%s", buy.body()).isEqualTo(201);
        assertThat(((Number) buy.body().get("registrationTax")).longValue()).as("첫 차는 등록세 면제").isZero();
        return p;
    }

    /** 그 회원의 차 한 대 (성능 모델 = super-italia, 가격 4,800) */
    private UUID car(Player p, boolean ride) {
        UUID template = jdbc.queryForObject("SELECT id FROM vehicle_templates WHERE code = 'seoul-car' AND version = 1", UUID.class);
        UUID asset = jdbc.queryForObject("""
                INSERT INTO owned_assets (asset_type, owner_player_id, creator_player_id, lifecycle_status)
                VALUES ('VEHICLE', ?::uuid, ?::uuid, 'ACTIVE') RETURNING id""", UUID.class, p.id(), p.id());
        jdbc.update("INSERT INTO vehicle_instances (owned_asset_id, vehicle_template_id, model_code) VALUES (?, ?, 'super-italia')",
                asset, template);
        if (ride) jdbc.update("""
                INSERT INTO player_vehicle_selections(player_id, world_id, vehicle_asset_id, updated_at)
                SELECT ?::uuid, id, ?, now() FROM worlds ORDER BY id LIMIT 1
                ON CONFLICT (player_id, world_id) DO UPDATE SET vehicle_asset_id = EXCLUDED.vehicle_asset_id, updated_at = EXCLUDED.updated_at
                """, p.id(), asset);
        return asset;
    }

    private static Map<String, Object> race(UUID raceId) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("raceId", raceId.toString());
        m.put("vehicleId", null);
        m.put("difficulty", "BEGINNER");
        m.put("inputMode", "HAND");
        m.put("finishRank", 1);
        m.put("finishTime", new BigDecimal("90"));
        m.put("bestLapTime", new BigDecimal("30"));
        m.put("completedLaps", 3);
        m.put("checkpointCount", 24);
        m.put("driftCount", 9);
        m.put("boostCount", 7);
        m.put("offroadTime", new BigDecimal("1.45"));
        m.put("dnf", false);
        return m;
    }

    private Res kart(Player p, UUID raceId, String k) {
        // 서버가 출발을 기록한 판만 결과를 받는다 (94초 전 출발)
        db.sql("""
                INSERT INTO kart_race_tickets(race_id, player_id, track_id, mode, started_at)
                VALUES (?, ?, 'rookie', 'GRAND_PRIX', now() - interval '94 seconds') ON CONFLICT (race_id) DO NOTHING
                """).params(raceId, id(p)).update();
        return fx().call(p, "POST", "/api/v1/kart-races", race(raceId), k);
    }

    @Test
    @DisplayName("마모: 카트 판 끝(서버 결과 저장)마다 센다 — 10판에 −10%, 같은 판 재전송은 한 번 (마모 입력은 판 키뿐, 화면 값 없음)")
    void 판_끝_마모() {
        Player me = owner();
        UUID car = car(me, true);
        UUID last = null;
        String lastKey = null;
        for (int i = 0; i < 9; i++) {
            last = UUID.randomUUID();
            lastKey = "race-" + last;
            assertThat(kart(me, last, lastKey).status()).isEqualTo(200);
        }
        assertThat(durability(car)).as("9판은 아직").isEqualTo(100);
        // 같은 판 재전송 (같은 키) — 판 수가 늘지 않는다
        assertThat(fx().call(me, "POST", "/api/v1/kart-races", race(last), lastKey).status()).isEqualTo(200);
        assertThat(durability(car)).isEqualTo(100);
        assertThat(kart(me, UUID.randomUUID(), key()).status()).isEqualTo(200);
        assertThat(durability(car)).as("10판째에 −10%").isEqualTo(90);
        assertThat(count("SELECT count(*) FROM vehicle_wear_events WHERE player_id = ?::uuid", me.id())).isEqualTo(10);
        // 훅 직접: 같은 raceKey 두 번 = 한 번
        db.sql("UPDATE vehicle_durability SET races_since_wear = 9 WHERE owned_asset_id = ?").param(car).update();
        wear.raceFinished(id(me), "test:once");
        wear.raceFinished(id(me), "test:once");
        assertThat(durability(car)).isEqualTo(80);
        // 최소 50%
        damage(car, 50);
        db.sql("UPDATE vehicle_durability SET races_since_wear = 9 WHERE owned_asset_id = ?").param(car).update();
        assertThat(kart(me, UUID.randomUUID(), key()).status()).isEqualTo(200);
        assertThat(durability(car)).isEqualTo(50);
        // 70% 아래면 감속 −3%
        assertThat(wear.speedFactor(car)).isEqualTo(0.97);
        damage(car, 70);
        assertThat(wear.speedFactor(car)).isEqualTo(1.0);
    }

    @Test
    @DisplayName("수리: 본문 cost · durability · playerId 무시, 서버 수리비 240, 같은 키 재전송 = 같은 응답 · 원장 1행, 다 고친 차 409")
    void 수리_위조_재전송() {
        Player me = owner();
        UUID car = car(me, false);
        damage(car, 50);
        coins(me, 1_000);
        Res list = fx().get(me, "/api/v1/me/vehicles/durability");
        assertThat(list.body().get("enabled")).isEqualTo(true);
        assertThat(list.list("items")).anyMatch(o -> car.toString().equals(((Map<?, ?>) o).get("vehicleAssetId"))
                && Integer.valueOf(240).equals(((Map<?, ?>) o).get("cost")) && Boolean.TRUE.equals(((Map<?, ?>) o).get("slowed")));

        String k = key();
        Map<String, Object> forged = Map.of("cost", 1, "charged", 0, "durability", 100, "playerId", UUID.randomUUID().toString(),
                "vehicleAssetId", UUID.randomUUID().toString());
        Res first = repair(me, car, forged, k);
        assertThat(first.status()).as("%s", first.body()).isEqualTo(200);
        assertThat(first.body().get("cost")).isEqualTo(240); // 4,800 × 1% × 50/10
        assertThat(first.body().get("charged")).isEqualTo(240);
        assertThat(first.body().get("durability")).isEqualTo(100);
        assertThat(balance(me)).isEqualTo(760);
        Res replay = repair(me, car, Map.of("cost", 9_999), k);
        assertThat(replay.status()).isEqualTo(200);
        assertThat(replay.body()).isEqualTo(first.body());
        assertThat(balance(me)).isEqualTo(760);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id = ?::uuid AND reason_type = 'VEHICLE_REPAIR'", me.id())).isEqualTo(1);
        assertThat(durability(car)).isEqualTo(100);
        // 다 고친 차를 새 키로: 409, 차감 없음
        Res again = repair(me, car, null, key());
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.code()).isEqualTo("VEHICLE_NOT_DAMAGED");
        // 키 없음 400
        damage(car, 60);
        assertThat(repair(me, car, null, null).status()).isEqualTo(400);
        assertThat(balance(me)).isEqualTo(760);
    }

    @Test
    @DisplayName("남의 차 · 없는 차 수리 404 — 남의 차는 그대로, 내 잔액 그대로")
    void 남의_차_404() {
        Player me = owner(), other = owner();
        UUID theirs = car(other, false);
        damage(theirs, 50);
        coins(me, 1_000);
        Res r = repair(me, theirs, null, key());
        assertThat(r.status()).isEqualTo(404);
        assertThat(r.code()).isEqualTo("VEHICLE_NOT_FOUND");
        assertThat(repair(me, UUID.randomUUID(), null, key()).status()).isEqualTo(404);
        assertThat(durability(theirs)).isEqualTo(50);
        assertThat(balance(me)).isEqualTo(1_000);
        assertThat(fx().get(me, "/api/v1/me/vehicles/durability").list("items"))
                .noneMatch(o -> theirs.toString().equals(((Map<?, ?>) o).get("vehicleAssetId")));
    }

    @Test
    @DisplayName("동시 수리 두 대 · 잔액은 한 대치(250) → 1건 성공 · 1건 422 INSUFFICIENT_COIN, 잔액 ≥ 0 · 원장 1행")
    void 동시_수리() throws Exception {
        Player me = owner();
        UUID a = car(me, false), b = car(me, false);
        damage(a, 50);
        damage(b, 50);
        coins(me, 250);
        CountDownLatch go = new CountDownLatch(1);
        List<CompletableFuture<Res>> calls = new ArrayList<>();
        for (UUID c : List.of(a, b)) calls.add(CompletableFuture.supplyAsync(() -> {
            try { go.await(); } catch (InterruptedException e) { throw new IllegalStateException(e); }
            return repair(me, c, null, key());
        }));
        go.countDown();
        List<Integer> statuses = new ArrayList<>();
        for (var f : calls) statuses.add(f.get().status());
        assertThat(statuses).containsExactlyInAnyOrder(200, 422);
        // 첫 수리 240, 둘째는 주 상한 남은 60 → 잔액 10 < 60 → 422
        assertThat(balance(me)).isEqualTo(10);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id = ?::uuid AND reason_type = 'VEHICLE_REPAIR'", me.id())).isEqualTo(1);
        assertThat(calls.stream().map(CompletableFuture::join).filter(r -> r.status() == 422).findFirst().orElseThrow().code())
                .isEqualTo("INSUFFICIENT_COIN");
    }

    @Test
    @DisplayName("주 300냥 상한: 240 → 60 → 0 (상한 넘는 수리는 무료)")
    void 주_상한() {
        Player me = owner();
        UUID a = car(me, false), b = car(me, false), c = car(me, false);
        for (UUID x : List.of(a, b, c)) damage(x, 50);
        coins(me, 5_000);
        assertThat(repair(me, a, null, key()).body().get("charged")).isEqualTo(240);
        assertThat(repair(me, b, null, key()).body().get("charged")).isEqualTo(60);
        Res free = repair(me, c, null, key());
        assertThat(free.status()).isEqualTo(200);
        assertThat(free.body().get("charged")).isEqualTo(0);
        assertThat(durability(c)).isEqualTo(100);
        assertThat(balance(me)).isEqualTo(4_700);
    }

    @Test
    @DisplayName("등록세: 첫 차 면제, 2대째부터 가격의 5% (서버 가격 · 본문 price 무시), 잔액이 가격 + 세금보다 적으면 422")
    void 등록세() {
        Player me = owner(); // 첫 차 super-italia, 세금 0
        String second = jdbc.queryForList("""
                SELECT model_code FROM vehicle_models WHERE NOT starter AND status = 'RETIRED' AND model_code NOT IN ('super-italia', 'racing-f1')
                ORDER BY model_code LIMIT 1""", String.class).stream().findFirst().orElse(null);
        org.junit.jupiter.api.Assumptions.assumeTrue(second != null, "은퇴 모델이 있어야 2대째 구매를 만들 수 있다");
        long price = jdbc.queryForObject("SELECT g.price FROM vehicle_models m JOIN vehicle_grades g ON g.code = m.grade_code WHERE m.model_code = ?",
                Long.class, second);
        long tax = (price * 500 + 9_999) / 10_000;
        jdbc.update("UPDATE vehicle_models SET status = 'ACTIVE' WHERE model_code = ?", second);
        try {
            coins(me, price + tax - 1);
            Res poor = fx().call(me, "POST", "/api/v1/me/vehicle-models/" + second + "/purchase", Map.of("price", 1, "registrationTax", 0), key());
            assertThat(poor.status()).isEqualTo(422);
            assertThat(poor.code()).isEqualTo("INSUFFICIENT_COIN");
            assertThat(balance(me)).isEqualTo(price + tax - 1);
            coins(me, price + tax);
            Res ok = fx().call(me, "POST", "/api/v1/me/vehicle-models/" + second + "/purchase", Map.of("price", 1, "registrationTax", 0), key());
            assertThat(ok.status()).as("%s", ok.body()).isEqualTo(201);
            assertThat(((Number) ok.body().get("pricePaid")).longValue()).isEqualTo(price);
            assertThat(((Number) ok.body().get("registrationTax")).longValue()).isEqualTo(tax);
            assertThat(balance(me)).isZero();
            assertThat(jdbc.queryForObject("SELECT -SUM(amount) FROM coin_transactions WHERE player_id = ?::uuid AND reason_type = 'VEHICLE_REGISTRATION'",
                    Long.class, me.id())).isEqualTo(tax);
        } finally {
            jdbc.update("UPDATE vehicle_models SET status = 'RETIRED' WHERE model_code = ?", second);
        }
    }
}
