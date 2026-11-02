package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 레이싱 리그 6a: 승급 보상(한 번 · 강등 뒤 유지) · 시즌 전환(RP 압축 · 정산 멱등 · 시즌 보상) · 오늘의 서킷 1위 (실제 HTTP · PostgreSQL). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RacingSeasonApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    @Autowired RacingSeasonService seasons;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String cookie, String csrfHeader, String csrfToken, String nickname) {}
    record Res(int status, JsonNode body) {}

    static final Map<String, Integer> BALANCED = Map.of("topSpeed", 40, "acceleration", 40, "cornering", 40, "braking", 40, "control", 40);

    Res send(String method, String path, Object body, Who who, String key) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (who != null) {
            b.header("Cookie", who.cookie());
            if (who.csrfHeader() != null) b.header(who.csrfHeader(), who.csrfToken());
        }
        if (key != null) b.header("Idempotency-Key", key);
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    Who join() throws Exception {
        String uid = "s" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), null, null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        UUID id = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        var csrf = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/csrf")).header("Cookie", cookie).GET().build(), HttpResponse.BodyHandlers.ofString());
        JsonNode c = json.readTree(csrf.body());
        return new Who(id, cookie, c.path("headerName").asString(), c.path("token").asString(), uid);
    }

    void setProfile(Who w, String tier, int rp, String series, int games, int wins, String peak) {
        db.sql("""
                INSERT INTO racing_profiles(player_id, tier, rp, series, series_games, series_wins, peak_tier, ranked_games, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 1, now())
                ON CONFLICT (player_id) DO UPDATE SET tier=EXCLUDED.tier, rp=EXCLUDED.rp, series=EXCLUDED.series,
                  series_games=EXCLUDED.series_games, series_wins=EXCLUDED.series_wins, peak_tier=EXCLUDED.peak_tier
                """).params(w.id(), tier, rp, series, games, wins, peak).update();
    }

    /** 지금 랭크 티어(프로필, 없으면 실버) 클래스 차: 서버는 클래스와 차가 맞는지 검사한다. */
    String rankedCar(Who w) {
        String tier = db.sql("SELECT tier FROM racing_profiles WHERE player_id=?").param(w.id()).query(String.class).optional().orElse("silver");
        return RacingLeagueApiTest.CAR.get(tier);
    }

    /** 랭크전 한 판: pace 1 = 기준 구간 그대로 (1위), 2 = 꼴찌. */
    JsonNode ranked(Who w, double pace) throws Exception {
        UUID raceId = UUID.randomUUID();
        Res r = send("POST", "/api/v1/racing/races/start", Map.of("mode", "ranked", "raceId", raceId, "carId", rankedCar(w), "carKey", "default", "stats", BALANCED), w, null);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        db.sql("UPDATE racing_race_tickets SET started_at = started_at - interval '30 minutes' WHERE race_id=?").param(raceId).update();
        var ref = RacingLeagueData.resolve(r.body().path("tier").asString(), r.body().path("mapId").asString(), LocalDate.now(RacingLeagueService.KST));
        List<Map<String, Object>> splits = new ArrayList<>();
        double t = 0;
        for (int lap = 1; lap <= 3; lap++)
            for (int s = 0; s < ref.sectors(); s++) {
                t += ref.sectorMin().get(s).doubleValue() * pace;
                splits.add(Map.of("lap", lap, "sector", s, "t", BigDecimal.valueOf(t).setScale(3, RoundingMode.HALF_UP)));
            }
        Res res = send("POST", "/api/v1/racing/races", Map.of("raceId", raceId, "dnf", false, "finishRank", 1, "finishTime", splits.get(splits.size() - 1).get("t"), "splits", splits), w, "k-" + raceId);
        assertThat(res.status()).as(res.body().toString()).isEqualTo(200);
        return res.body();
    }

    List<String> codes(Who w) throws Exception {
        Res r = send("GET", "/api/v1/racing/rewards", null, w, null);
        assertThat(r.status()).isEqualTo(200);
        List<String> out = new ArrayList<>();
        r.body().path("items").forEach(n -> out.add(n.path("code").asString()));
        return out;
    }

    int stock(Who w, String item) {
        return db.sql("SELECT COALESCE((SELECT quantity FROM customization_stock WHERE player_id=? AND item_code=?), 0)").params(w.id(), item).query(Integer.class).single();
    }

    @Test
    void promotionRewardsOnceAndKeptAfterRelegation() throws Exception {
        Who w = join();
        // 실버 승급전 마지막 판 1위 → 골드, 레이싱 슈트
        setProfile(w, "silver", 1000, "promotion", 2, 1, "silver");
        JsonNode up = ranked(w, 1.0);
        assertThat(up.path("rank").path("tier").asString()).isEqualTo("gold");
        assertThat(up.path("rank").path("rewards").get(0).asString()).contains("레이싱 슈트");
        assertThat(codes(w)).containsExactly("promo:gold");
        assertThat(stock(w, "racing_suit")).isEqualTo(1);
        // 강등 보호전 마지막 판 꼴찌 → 실버로, 슈트는 그대로
        setProfile(w, "gold", 0, "relegation", 2, 0, "gold");
        JsonNode down = ranked(w, 2.0);
        assertThat(down.path("rank").path("tier").asString()).isEqualTo("silver");
        assertThat(stock(w, "racing_suit")).isEqualTo(1);
        // 다시 골드로 올라가도 두 번 주지 않음 (peak 가 이미 골드)
        setProfile(w, "silver", 1000, "promotion", 2, 1, "gold");
        JsonNode again = ranked(w, 1.0);
        assertThat(again.path("rank").path("tier").asString()).isEqualTo("gold");
        assertThat(again.path("rank").has("rewards")).isFalse();
        assertThat(codes(w)).containsExactly("promo:gold");
        // 옷장에서 입기 (회원 꾸미기 API) · 상점에서는 못 삼
        assertThat(db.sql("SELECT COUNT(*) FROM customization_stock WHERE player_id=? AND item_code='racing_suit'").param(w.id()).query(Integer.class).single()).isEqualTo(1);

        // 플래티넘 → 다이아: 섬 차고 F1 모델 (값 0)
        setProfile(w, "platinum", 1000, "promotion", 2, 1, "platinum");
        JsonNode f1 = ranked(w, 1.0);
        assertThat(f1.path("rank").path("tier").asString()).isEqualTo("diamond");
        assertThat(db.sql("SELECT COUNT(*) FROM player_vehicle_models WHERE player_id=? AND model_code='racing-f1'")
                .param(w.id()).query(Integer.class).single()).isZero();
        UUID f1Asset = db.sql("""
                SELECT rv.owned_asset_id
                  FROM racing_reward_vehicles rv
                  JOIN owned_assets a ON a.id = rv.owned_asset_id
                  JOIN vehicle_instances vi ON vi.owned_asset_id = a.id
                 WHERE rv.player_id = ? AND rv.reward_code = 'promo:diamond'
                   AND a.lifecycle_status = 'ACTIVE' AND a.tradable = FALSE
                   AND vi.model_code = 'racing-f1'
                """).param(w.id()).query(UUID.class).single();
        assertThat(f1Asset).isNotNull();
        JsonNode assets = send("GET", "/api/v1/me/assets?type=VEHICLE", null, w, null).body();
        JsonNode f1Item = null;
        for (JsonNode item : assets.path("items")) {
            if (f1Asset.toString().equals(item.path("assetId").asString())) f1Item = item;
        }
        assertThat(f1Item).isNotNull();
        assertThat(f1Item.path("customizable").asBoolean()).isFalse();
        Res customizeAttempt = send("GET", "/api/v1/vehicles/" + f1Asset + "/customizations", null, w, null);
        assertThat(customizeAttempt.status()).isEqualTo(422);
        assertThat(customizeAttempt.body().path("code").asString()).isEqualTo("INCOMPATIBLE_TEMPLATE");
        JsonNode worlds = send("GET", "/api/v1/worlds", null, w, null).body();
        String worldId = worlds.path("items").get(0).path("id").asString();
        assertThat(send("PUT", "/api/v1/me/worlds/" + worldId + "/active-vehicle",
                Map.of("vehicleAssetId", f1Asset), w, null).status()).isEqualTo(200);
        JsonNode activeF1 = send("GET", "/api/v1/me/worlds/" + worldId + "/active-vehicle", null, w, null).body();
        assertThat(activeF1.path("vehicleTemplate").path("model").path("modelCode").asString())
                .isEqualTo("racing-f1");
        Res skinAttempt = send("PUT", "/api/v1/me/vehicles/" + f1Asset + "/model",
                Map.of("modelCode", "racing-f1"), w, null);
        assertThat(skinAttempt.status()).isEqualTo(422);
        assertThat(skinAttempt.body().path("code").asString()).isEqualTo("REWARD_VEHICLE_NOT_CUSTOMIZATION");
        assertThat(codes(w)).anyMatch(code -> code.equals("promo:diamond"))
                .anyMatch(code -> code.startsWith("promo:diamond:title:"));
        String title = db.sql("SELECT label FROM racing_rewards WHERE player_id=? AND kind='title'")
                .param(w.id()).query(String.class).single();
        assertThat(title).isIn("The Pilot", "Fast & Furious", "The Fastest", "Pole Position");
        Res publicTitles = send("GET", "/api/v1/racing/public/titles", null, null, null);
        assertThat(publicTitles.status()).isEqualTo(200);
        assertThat(publicTitles.body()).anyMatch(row -> row.path("nickname").asString().equals(w.nickname())
                && row.path("title").asString().equals(title));
        db.sql("DELETE FROM racing_rewards WHERE player_id=? AND code LIKE 'promo:diamond:title:%'").param(w.id()).update();
        ranked(w, 1.0);
        assertThat(db.sql("SELECT COUNT(*) FROM racing_rewards WHERE player_id=? AND code LIKE 'promo:diamond:title:%'")
                .param(w.id()).query(Integer.class).single()).isEqualTo(1);
        ranked(w, 1.0);
        assertThat(db.sql("SELECT COUNT(*) FROM racing_rewards WHERE player_id=? AND code LIKE 'promo:diamond:title:%'")
                .param(w.id()).query(Integer.class).single()).isEqualTo(1);
        // 6b: 섬에서 F1 차체(realModel f1)로 · 슈퍼카보다 빠른 튜닝
        assertThat(db.sql("SELECT appearance_config->>'realModel' FROM vehicle_models WHERE model_code='racing-f1'").query(String.class).single()).isEqualTo("f1");
        assertThat(db.sql("SELECT (tuning_config->>'speed')::int FROM vehicle_models WHERE model_code='racing-f1'").query(Integer.class).single()).isEqualTo(10);
    }

    @Test
    void seasonRolloverCompressesRpAndSettlesOnce() throws Exception {
        Who champ = join(), second = join(), third = join(), gold = join();
        List<UUID> mine = List.of(champ.id(), second.id(), third.id(), gold.id());
        setProfile(champ, "diamond", 900, null, 0, 0, "diamond");
        setProfile(second, "diamond", 800, null, 0, 0, "diamond");
        setProfile(third, "diamond", 700, "relegation", 1, 0, "diamond");
        setProfile(gold, "gold", 400, null, 0, 0, "gold");
        // 다른 테스트가 만든 프로필은 잠깐 시즌 밖으로 (순위가 섞이지 않게) — 끝나면 되돌림
        db.sql("UPDATE racing_profiles SET season = 0 WHERE season = 1 AND NOT (player_id = ANY(?))").param(mine.toArray(new UUID[0])).update();
        var s1 = seasons.current();
        try {
            assertThat(seasons.rollover(s1.endsAt().minusSeconds(60))).isZero(); // 아직 안 끝남
            Instant after = s1.endsAt().plusSeconds(1);
            assertThat(seasons.rollover(after)).isEqualTo(1);
            assertThat(seasons.rollover(after)).isZero(); // 두 번째는 아무것도 안 함
            assertThat(seasons.current().id()).isEqualTo(s1.id() + 1);

            // RP 압축 · 티어 유지 · 강등전 초기화
            var rows = db.sql("SELECT player_id, tier, rp, season, series FROM racing_profiles WHERE player_id = ANY(?)").param(mine.toArray(new UUID[0]))
                    .query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3), rs.getInt(4), rs.getString(5)}).list();
            Map<UUID, Object[]> by = new HashMap<>();
            rows.forEach(r -> by.put((UUID) r[0], r));
            assertThat(by.get(champ.id())[2]).isEqualTo(700);
            assertThat(by.get(third.id())[2]).isEqualTo(600);
            assertThat(by.get(third.id())[4]).isNull();
            assertThat(by.get(gold.id())[1]).isEqualTo("gold");
            assertThat(by.get(gold.id())[2]).isEqualTo(450);
            assertThat(by.get(gold.id())[3]).isEqualTo(s1.id() + 1);

            // 시즌 보상: 1위 황금 헬멧 · 칭호 · 리버리 · 트로피 · 배지, 2 · 3위 은 · 동 헬멧
            assertThat(codes(champ)).contains("season:" + s1.id() + ":helmet", "season:" + s1.id() + ":title", "livery:gold", "season:" + s1.id() + ":trophy", "season:" + s1.id() + ":badge");
            assertThat(stock(champ, "racing_helmet_gold")).isEqualTo(1);
            assertThat(stock(second, "racing_helmet_silver")).isEqualTo(1);
            assertThat(stock(third, "racing_helmet_bronze")).isEqualTo(1);
            assertThat(stock(third, "racing_trophy_season")).isEqualTo(1);
            assertThat(codes(gold)).containsExactly("season:" + s1.id() + ":badge"); // 골드 혼자 → 상위 10% = 1명
            assertThat(db.sql("SELECT COUNT(*) FROM player_race_badges WHERE player_id=?").param(gold.id()).query(Integer.class).single()).isEqualTo(1);

            // 칭호 · 명예의 전당 (손님도)
            Res titles = send("GET", "/api/v1/racing/public/titles", null, null, null);
            assertThat(titles.status()).isEqualTo(200);
            assertThat(titles.body().toString()).contains(champ.nickname()).contains("시즌 챔피언").contains(second.nickname());
            Res hall = send("GET", "/api/v1/racing/public/hall-of-fame", null, null, null);
            assertThat(hall.status()).isEqualTo(200);
            assertThat(hall.body().path("nickname").asString()).isEqualTo(champ.nickname());
            assertThat(send("GET", "/api/v1/racing/profile", null, champ, null).body().path("season").asInt()).isEqualTo(s1.id() + 1);
        } finally {
            // 다른 테스트를 위해 첫 시즌으로 되돌림
            db.sql("DELETE FROM racing_seasons WHERE id > ?").param(s1.id()).update();
            db.sql("UPDATE racing_seasons SET status='ACTIVE', settled_at=NULL WHERE id=?").param(s1.id()).update();
            db.sql("DELETE FROM racing_season_results WHERE season=?").param(s1.id()).update();
            db.sql("UPDATE racing_profiles SET season=? WHERE season <> ?").params(s1.id(), s1.id()).update();
        }
    }

    @Test
    void dailyCircuitKingGetsTitleAndCappedCoinsOnce() throws Exception {
        Who fast = join(), slow = join();
        LocalDate day = LocalDate.now(RacingLeagueService.KST).minusDays(3);
        String map = "daily-silver-" + day;
        for (Object[] p : List.of(new Object[] {fast, "40.100"}, new Object[] {slow, "41.500"})) {
            Who w = (Who) p[0];
            db.sql("""
                    INSERT INTO racing_results(id, player_id, race_id, idempotency_key, request_hash, tier, car_id, car_key, stats, map_id, laps, ai_count,
                      dnf, finish_rank, finish_time, best_lap_time, lap_times, response_json, created_at)
                    VALUES (?, ?, ?, ?, ?, 'silver', 'kart-red', 'default', '{}'::jsonb, ?, 3, 0, false, 1, 130, ?, '[]'::jsonb, '{}'::jsonb, now())
                    """).params(UUID.randomUUID(), w.id(), UUID.randomUUID(), "d-" + UUID.randomUUID(), "0".repeat(64), map, new BigDecimal((String) p[1])).update();
        }
        // 오늘 이미 게임 보상 2800 받음 → 서킷 킹 500 은 시즌 보상(SEASON_REWARD, 13번 10장 #3)이라 하루 한도에 안 잘림
        long before = db.sql("SELECT coin_balance FROM players WHERE id=?").param(fast.id()).query(Long.class).single();
        db.sql("INSERT INTO coin_transactions(player_id, amount, balance_after, reason_type) VALUES (?, 2800, ?, 'GAME_REWARD')").params(fast.id(), before).update();
        Instant now = Instant.now();
        assertThat(seasons.settleDaily(LocalDate.now(RacingLeagueService.KST), now)).isZero(); // 끝나지 않은 날
        assertThat(seasons.settleDaily(day, now)).isGreaterThanOrEqualTo(1);
        assertThat(seasons.settleDaily(day, now)).isZero();
        Res mine = send("GET", "/api/v1/racing/rewards", null, fast, null);
        JsonNode item = mine.body().path("items").get(0);
        assertThat(item.path("code").asString()).isEqualTo("daily:silver:" + day);
        assertThat(item.path("coins").asLong()).isEqualTo(500);
        assertThat(db.sql("SELECT coin_balance FROM players WHERE id=?").param(fast.id()).query(Long.class).single()).isEqualTo(before + 500);
        assertThat(db.sql("SELECT COALESCE(SUM(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type='SEASON_REWARD'").param(fast.id()).query(Long.class).single())
                .isEqualTo(500);
        assertThat(codes(slow)).isEmpty();
    }
}
