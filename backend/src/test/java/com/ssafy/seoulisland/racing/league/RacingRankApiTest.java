package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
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

/** 레이싱 리그 4b: 랭크전(서버 맵 · 서버 AI 순위) → RP · 승급전 · 강등 보호전 · 랭킹 (실제 HTTP · PostgreSQL). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RacingRankApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired RacingRankService rankService;
    @Autowired JsonMapper json;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String cookie, String csrfHeader, String csrfToken, String nickname) {}
    record Res(int status, JsonNode body) {}
    record Race(UUID raceId, String tier, String mapId) {}

    static final Map<String, Integer> BALANCED = Map.of("topSpeed", 40, "acceleration", 40, "cornering", 40, "braking", 40, "control", 40);
    /** 1위: 기준 구간 그대로 (가장 빠른 AI ≈ 기준 × 1.05+) · 꼴찌: 기준 × 2 (가장 느린 AI ≈ 기준 × 1.5) */
    static final double WIN = 1.0, LOSE = 2.0;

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

    static final int UNLOCKED_XP = 250;

    Who join() throws Exception {
        String uid = "q" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), null, null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        UUID id = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        var csrf = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/csrf")).header("Cookie", cookie).GET().build(), HttpResponse.BodyHandlers.ofString());
        JsonNode c = json.readTree(csrf.body());
        // 레이싱 레벨 잠금(racing-tiers.json unlockLevel)을 넘게: 레벨 6 = 모든 클래스
        db.sql("INSERT INTO racing_xp(player_id, xp) VALUES (?, ?)").params(id, UNLOCKED_XP).update();
        return new Who(id, cookie, c.path("headerName").asString(), c.path("token").asString(), uid);
    }

    void setProfile(Who w, String tier, int rp, String series, int games, int wins) {
        db.sql("""
                INSERT INTO racing_profiles(player_id, tier, rp, series, series_games, series_wins, peak_tier, ranked_games, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 1, now())
                ON CONFLICT (player_id) DO UPDATE SET tier=EXCLUDED.tier, rp=EXCLUDED.rp, series=EXCLUDED.series,
                  series_games=EXCLUDED.series_games, series_wins=EXCLUDED.series_wins, peak_tier=EXCLUDED.peak_tier
                """).params(w.id(), tier, rp, series, games, wins, tier).update();
    }

    /** 지금 랭크 티어(프로필, 없으면 실버) 클래스 차: 서버는 클래스와 차가 맞는지 검사한다. */
    String rankedCar(Who w) {
        String tier = db.sql("SELECT tier FROM racing_profiles WHERE player_id=?").param(w.id()).query(String.class).optional().orElse("silver");
        return RacingLeagueApiTest.CAR.get(tier);
    }

    /** 랭크전 출발 (맵 · 랩 · AI 는 서버가) + 티켓 출발 시각을 30분 전으로 (실제로 달린 시간처럼). */
    Race rankedStart(Who w) throws Exception {
        UUID raceId = UUID.randomUUID();
        Res r = send("POST", "/api/v1/racing/races/start", Map.of("mode", "ranked", "raceId", raceId, "carId", rankedCar(w), "carKey", "default", "stats", BALANCED), w, null);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        assertThat(r.body().path("laps").asInt()).isEqualTo(3);
        assertThat(r.body().path("aiCount").asInt()).isEqualTo(7);
        assertThat(r.body().path("ai").size()).isEqualTo(7);
        db.sql("UPDATE racing_race_tickets SET started_at = started_at - interval '30 minutes' WHERE race_id=?").param(raceId).update();
        return new Race(raceId, r.body().path("tier").asString(), r.body().path("mapId").asString());
    }

    /** 그 맵 기준 구간 × pace 로 3랩. 클라이언트 순위는 일부러 엉터리(8위)로 — 서버가 다시 계산해야 한다. */
    Map<String, Object> body(Race race, double pace) {
        var ref = RacingLeagueData.resolve(race.tier(), race.mapId(), LocalDate.now(RacingLeagueService.KST));
        List<Map<String, Object>> splits = new ArrayList<>();
        double t = 0;
        for (int lap = 1; lap <= 3; lap++)
            for (int s = 0; s < ref.sectors(); s++) {
                t += ref.sectorMin().get(s).doubleValue() * pace;
                splits.add(Map.of("lap", lap, "sector", s, "t", BigDecimal.valueOf(t).setScale(3, RoundingMode.HALF_UP)));
            }
        return Map.of("raceId", race.raceId(), "dnf", false, "finishRank", 8, "finishTime", splits.get(splits.size() - 1).get("t"), "splits", splits);
    }

    JsonNode ranked(Who w, double pace) throws Exception {
        Race race = rankedStart(w);
        Res r = send("POST", "/api/v1/racing/races", body(race, pace), w, "k-" + race.raceId());
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        return r.body();
    }

    JsonNode profile(Who w) throws Exception {
        return send("GET", "/api/v1/racing/profile", null, w, null).body();
    }

    @Test
    void serverRecomputesRankAndAppliesRp() throws Exception {
        Who w = join();
        assertThat(profile(w).path("tier").asString()).isEqualTo("silver");
        JsonNode win = ranked(w, WIN);
        assertThat(win.path("mode").asString()).isEqualTo("ranked");
        assertThat(win.path("finishRank").asInt()).isEqualTo(1); // 클라이언트는 8위라고 보냄
        assertThat(win.path("rank").path("delta").asInt()).isEqualTo(40);
        assertThat(win.path("standings").size()).isEqualTo(8);
        assertThat(win.path("standings").get(0).path("me").asBoolean()).isTrue();
        JsonNode lose = ranked(w, LOSE);
        assertThat(lose.path("finishRank").asInt()).isEqualTo(8);
        assertThat(lose.path("rank").path("delta").asInt()).isEqualTo(-14); // 실버 내리는 폭 ×0.5
        assertThat(profile(w).path("rp").asInt()).isEqualTo(26);
    }

    @Test
    void replayDoesNotApplyRpTwice() throws Exception {
        Who w = join();
        Race race = rankedStart(w);
        var b = body(race, WIN);
        assertThat(send("POST", "/api/v1/racing/races", b, w, "k-" + race.raceId()).status()).isEqualTo(200);
        Res again = send("POST", "/api/v1/racing/races", b, w, "k-" + race.raceId());
        assertThat(again.body().path("replay").asBoolean()).isTrue();
        assertThat(again.body().path("rank").path("rp").asInt()).isEqualTo(40);
        assertThat(profile(w).path("rp").asInt()).isEqualTo(40);
        assertThat(profile(w).path("rankedGames").asInt()).isEqualTo(1);
    }

    @Test
    void promotionSeriesSuccess() throws Exception {
        Who w = join();
        setProfile(w, "gold", 990, null, 0, 0);
        JsonNode first = ranked(w, WIN);
        assertThat(first.path("rank").path("event").asString()).isEqualTo("promotion_started");
        assertThat(first.path("rank").path("rp").asInt()).isEqualTo(1000);
        assertThat(ranked(w, WIN).path("rank").path("event").asString()).isEqualTo("promotion_progress");
        assertThat(ranked(w, LOSE).path("rank").path("series").path("wins").asInt()).isEqualTo(1);
        JsonNode up = ranked(w, WIN);
        assertThat(up.path("rank").path("event").asString()).isEqualTo("promoted");
        JsonNode p = profile(w);
        assertThat(p.path("tier").asString()).isEqualTo("platinum");
        assertThat(p.path("rp").asInt()).isEqualTo(200);
        assertThat(p.path("peakTier").asString()).isEqualTo("platinum");
        assertThat(p.has("series")).isFalse();
        // 다음 랭크전은 플래티넘 맵
        assertThat(rankedStart(w).tier()).isEqualTo("platinum");
    }

    @Test
    void promotionSeriesFailure() throws Exception {
        Who w = join();
        setProfile(w, "gold", 1000, "promotion", 0, 0);
        assertThat(ranked(w, LOSE).path("rank").path("event").asString()).isEqualTo("promotion_progress");
        JsonNode fail = ranked(w, LOSE);
        assertThat(fail.path("rank").path("event").asString()).isEqualTo("promotion_failed");
        assertThat(profile(w).path("tier").asString()).isEqualTo("gold");
        assertThat(profile(w).path("rp").asInt()).isEqualTo(800);
    }

    @Test
    void relegationSeriesSavedAndRelegated() throws Exception {
        Who a = join();
        setProfile(a, "gold", 0, null, 0, 0);
        JsonNode start = ranked(a, LOSE);
        assertThat(start.path("rank").path("event").asString()).isEqualTo("relegation_started");
        assertThat(start.path("rank").path("series").path("kind").asString()).isEqualTo("relegation");
        assertThat(ranked(a, WIN).path("rank").path("event").asString()).isEqualTo("relegation_saved");
        assertThat(profile(a).path("rp").asInt()).isEqualTo(100);
        assertThat(profile(a).path("tier").asString()).isEqualTo("gold");

        Who b = join();
        setProfile(b, "gold", 0, "relegation", 0, 0);
        ranked(b, LOSE);
        ranked(b, LOSE);
        JsonNode down = ranked(b, LOSE);
        assertThat(down.path("rank").path("event").asString()).isEqualTo("relegated");
        JsonNode p = profile(b);
        assertThat(p.path("tier").asString()).isEqualTo("silver");
        assertThat(p.path("rp").asInt()).isEqualTo(700);
        assertThat(p.path("peakTier").asString()).isEqualTo("gold"); // 받은 승급 보상은 그대로 (6a)
    }

    @Test
    void silverHasNoRelegation() throws Exception {
        Who w = join();
        JsonNode lose = ranked(w, LOSE);
        assertThat(lose.path("rank").has("event")).isFalse();
        assertThat(lose.path("rank").path("rp").asInt()).isZero();
        assertThat(profile(w).has("series")).isFalse();
    }

    @Test
    void abandonedRankedTicketIsForfeitedAndTierIsChecked() throws Exception {
        Who w = join();
        setProfile(w, "gold", 500, null, 0, 0);
        Race abandoned = rankedStart(w);
        rankedStart(w); // 앞 판을 버리고 다시 → 앞 판은 꼴찌
        assertThat(profile(w).path("rp").asInt()).isEqualTo(472);
        Res late = send("POST", "/api/v1/racing/races", body(abandoned, WIN), w, "k-" + abandoned.raceId());
        assertThat(late.status()).isEqualTo(409);
        // 데모(app.racing.demo-unlock, 기본 켬)면 다른 클래스 차도 받고, 끄면(정식 시즌) 내 클래스만
        Res demo = send("POST", "/api/v1/racing/races/start",
                Map.of("mode", "ranked", "tier", "diamond", "raceId", UUID.randomUUID(), "carId", "f1-ferrari", "carKey", "default", "stats", BALANCED), w, null);
        assertThat(demo.status()).as(demo.body().toString()).isEqualTo(200);
        assertThat(demo.body().path("tier").asString()).isEqualTo("diamond");
        rankService.setDemoUnlock(false);
        try {
            Res wrongTier = send("POST", "/api/v1/racing/races/start",
                    Map.of("mode", "ranked", "tier", "diamond", "raceId", UUID.randomUUID(), "carId", "f1-ferrari", "carKey", "default", "stats", BALANCED), w, null);
            assertThat(wrongTier.status()).isEqualTo(409);
            assertThat(wrongTier.body().path("code").asString()).isEqualTo("RACING_RANKED_TIER");
        } finally {
            rankService.setDemoUnlock(true);
        }
    }

    @Test
    void rankedTicketChecksClassCarAndAssist() throws Exception {
        Who w = join();
        setProfile(w, "gold", 500, null, 0, 0);
        // 골드 랭크전에 카트 차 · F1 보조 → 400 (외형으로 성능 모델을 바꾸지 못하게)
        Res kart = send("POST", "/api/v1/racing/races/start", Map.of("mode", "ranked", "raceId", UUID.randomUUID(), "carId", "kart-red", "carKey", "default", "stats", BALANCED), w, null);
        assertThat(kart.status()).isEqualTo(400);
        Res f1Assist = send("POST", "/api/v1/racing/races/start", Map.of("mode", "ranked", "raceId", UUID.randomUUID(), "carId", "gt4-media-blue", "carKey", "default",
                "stats", BALANCED, "assistProfile", "F1_RAW"), w, null);
        assertThat(f1Assist.status()).isEqualTo(400);
        Res ok = send("POST", "/api/v1/racing/races/start", Map.of("mode", "ranked", "raceId", UUID.randomUUID(), "carId", "gt4-media-blue", "carKey", "default",
                "stats", BALANCED, "assistProfile", "GT4_BALANCED"), w, null);
        assertThat(ok.status()).as(ok.body().toString()).isEqualTo(200);
        assertThat(ok.body().path("tier").asString()).isEqualTo("gold");
        // 랭크전 F1 = 자동 보정 없음: 연습 보조(F1_PRACTICE_MID)로는 출발 못 함, F1_RAW 는 됨 (데모: 다른 클래스 차)
        Res practice = send("POST", "/api/v1/racing/races/start", Map.of("mode", "ranked", "tier", "diamond", "raceId", UUID.randomUUID(), "carId", "f1-haas", "carKey", "default",
                "stats", BALANCED, "assistProfile", "F1_PRACTICE_MID"), w, null);
        assertThat(practice.status()).isEqualTo(400);
        assertThat(practice.body().toString()).contains("assistProfile");
        Res raw = send("POST", "/api/v1/racing/races/start", Map.of("mode", "ranked", "tier", "diamond", "raceId", UUID.randomUUID(), "carId", "f1-haas", "carKey", "default",
                "stats", BALANCED, "assistProfile", "F1_RAW"), w, null);
        assertThat(raw.status()).as(raw.body().toString()).isEqualTo(200);
    }

    @Test
    void rankedMapAndLapsCanBeChosenFromValidatedMaps() throws Exception {
        Who w = join();
        setProfile(w, "gold", 500, null, 0, 0);
        Res r = send("POST", "/api/v1/racing/races/start", Map.of("mode", "ranked", "raceId", UUID.randomUUID(), "carId", "gt4-strada-red", "carKey", "default",
                "stats", BALANCED, "mapId", "seoul-namsan", "laps", 5), w, null);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        assertThat(r.body().path("mapId").asString()).isEqualTo("seoul-namsan");
        assertThat(r.body().path("laps").asInt()).isEqualTo(5);
        // 검증되지 않은 맵 · 다른 클래스 맵 · 이상한 랩 → 서버가 고른 검증 맵 · 3랩
        Res bad = send("POST", "/api/v1/racing/races/start", Map.of("mode", "ranked", "raceId", UUID.randomUUID(), "carId", "gt4-strada-red", "carKey", "default",
                "stats", BALANCED, "mapId", "monza", "laps", 99), w, null);
        assertThat(bad.status()).isEqualTo(200);
        assertThat(bad.body().path("mapId").asString()).isNotEqualTo("monza");
        assertThat(RacingLeagueData.resolve("gold", bad.body().path("mapId").asString(), LocalDate.now(RacingLeagueService.KST))).isNotNull(); // 서버 고르기 = 실제 맵 · 시드 풀
        assertThat(bad.body().path("laps").asInt()).isEqualTo(3);
    }

    @Test
    void rankingsAllFriendsMeAndMapBoard() throws Exception {
        Who a = join(), b = join();
        // 다이아 티어를 테스트 전용으로 깨끗하게 쓰기 어려워 RP 를 크게 벌려 순서만 본다
        setProfile(a, "platinum", 999, null, 0, 0);
        setProfile(b, "platinum", 998, null, 0, 0);
        JsonNode all = send("GET", "/api/v1/racing/rankings?tier=platinum&scope=all&size=50", null, a, null).body();
        List<String> names = new ArrayList<>();
        all.path("items").forEach(r -> names.add(r.path("nickname").asString()));
        assertThat(names.indexOf(a.nickname())).isLessThan(names.indexOf(b.nickname()));
        assertThat(all.path("mine").path("nickname").asString()).isEqualTo(a.nickname());
        JsonNode friends = send("GET", "/api/v1/racing/rankings?tier=platinum&scope=friends", null, a, null).body();
        assertThat(friends.path("items").size()).isEqualTo(1); // 친구가 없으면 나만
        JsonNode me = send("GET", "/api/v1/racing/rankings?tier=platinum&scope=me", null, b, null).body();
        assertThat(me.path("items").size()).isEqualTo(1);
        assertThat(me.path("items").get(0).path("me").asBoolean()).isTrue();
        assertThat(send("GET", "/api/v1/racing/rankings?tier=bronze", null, a, null).status()).isEqualTo(400);

        // 맵 최고 랩: 랭크전으로 달린 맵
        Who c = join();
        Race race = rankedStart(c);
        send("POST", "/api/v1/racing/races", body(race, WIN), c, "k-" + race.raceId());
        JsonNode map = send("GET", "/api/v1/racing/rankings/maps?tier=silver&mapId=" + race.mapId() + "&scope=me", null, c, null).body();
        assertThat(map.path("items").size()).isEqualTo(1);
        assertThat(map.path("mine").path("bestLap").decimalValue().signum()).isPositive();
    }
}
