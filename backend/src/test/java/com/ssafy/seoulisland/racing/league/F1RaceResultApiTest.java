package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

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

/** 6번 작업 1장 (F1 2안): 서버 인정 완주 · 서버 순위 · f1_race_results · 위조 · 사칭 · 재전송 거절. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class F1RaceResultApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String nick, String cookie, String csrfHeader, String csrfToken) {}
    record Res(int status, JsonNode body) {}

    Res send(String method, String path, Object body, Who who) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (who != null) {
            b.header("Cookie", who.cookie());
            b.header(who.csrfHeader(), who.csrfToken());
        }
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    Who join() throws Exception {
        String uid = "r" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        UUID id = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        var csrf = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/csrf")).header("Cookie", cookie).GET().build(), HttpResponse.BodyHandlers.ofString());
        JsonNode c = json.readTree(csrf.body());
        return new Who(id, uid, cookie, c.path("headerName").asString(), c.path("token").asString());
    }

    UUID race(Who host, String track, Integer laps, String hostPeer, List<String> peers) throws Exception {
        Map<String, Object> b = new HashMap<>();
        b.put("trackId", track);
        if (laps != null) b.put("laps", laps);
        if (hostPeer != null) b.put("hostPeerId", hostPeer);
        if (peers != null) b.put("peers", peers);
        Res r = send("POST", "/api/v1/racing/f1/races", b, host);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        return UUID.fromString(r.body().path("raceId").asString());
    }

    Res lap(Who who, UUID race, String source, String peer, String key, String lap) throws Exception {
        return lap(who, race, source, peer, key, lap, null);
    }

    Res lap(Who who, UUID race, String source, String peer, String key, String lap, Boolean valid) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("source", source);
        body.put("peerId", peer);
        body.put("lap", new BigDecimal(lap));
        if (key != null) body.put("lapKey", key);
        if (valid != null) body.put("valid", valid);
        return send("POST", "/api/v1/racing/f1/races/" + race + "/laps", body, who);
    }

    /** 손님 랩 한 개: 본인 SELF + 방장 HOST (오차 안) → 검증 */
    void pairedLap(Who host, Who guest, UUID race, String peer, String key, String lap) throws Exception {
        Res self = lap(guest, race, "SELF", peer, key, lap);
        assertThat(self.status()).as(self.body().toString()).isEqualTo(200);
        Res h = lap(host, race, "HOST", peer, null, new BigDecimal(lap).add(new BigDecimal("0.120")).toPlainString());
        assertThat(h.body().path("verified").asBoolean()).as(h.body().toString()).isTrue();
    }

    void startedAgo(UUID race, int seconds) {
        db.sql("UPDATE f1_races SET created_at = now() - make_interval(secs => ?) WHERE id=?").params(seconds, race).update();
    }

    Res finish(Who who, UUID race) throws Exception {
        return send("POST", "/api/v1/racing/f1/races/" + race + "/finish", null, who);
    }

    JsonNode row(JsonNode results, Who who) {
        for (JsonNode r : results) if (who.id().toString().equals(r.path("playerId").asString())) return r;
        throw new AssertionError("no result for " + who.nick() + " in " + results);
    }

    int count(String sql, UUID race) {
        return db.sql(sql).param(race).query(Integer.class).single();
    }

    @Test
    void 서버가_랩_합으로_순위를_다시_매기고_포인트를_준다() throws Exception {
        Who host = join(), a = join(), b = join();
        String key = "best:f1-ferrari:monza";
        UUID race = race(host, "monza", 3, "ph", List.of("pa", "pb"));
        startedAgo(race, 400);
        for (int i = 0; i < 3; i++) {
            pairedLap(host, a, race, "pa", key, "100.000");
            pairedLap(host, b, race, "pb", key, "95.000");
            assertThat(lap(host, race, "SELF", "ph", key, "98.000").body().path("verified").asBoolean()).isTrue();
        }
        Res done = finish(host, race);
        assertThat(done.status()).as(done.body().toString()).isEqualTo(200);
        assertThat(done.body().size()).isEqualTo(3);
        assertThat(row(done.body(), b).path("position").asInt()).isEqualTo(1);
        assertThat(row(done.body(), b).path("points").asInt()).isEqualTo(25);
        assertThat(row(done.body(), host).path("position").asInt()).isEqualTo(2);
        assertThat(row(done.body(), a).path("position").asInt()).isEqualTo(3);
        assertThat(row(done.body(), a).path("points").asInt()).isEqualTo(15);
        assertThat(row(done.body(), a).path("totalTime").decimalValue()).isEqualByComparingTo("300.000");
        assertThat(row(done.body(), a).path("finishers").asInt()).isEqualTo(3);
        assertThat(count("SELECT count(*) FROM f1_race_results WHERE race_id=?", race)).isEqualTo(3);
    }

    @Test
    void 방장_보고와_어긋난_위조_랩은_완주로_치지_않는다() throws Exception {
        Who host = join(), a = join();
        String key = "best:f1-ferrari:spa";
        UUID race = race(host, "spa", 2, "ph", List.of("pa"));
        startedAgo(race, 400);
        pairedLap(host, a, race, "pa", key, "110.000");
        // 둘째 랩: 본인은 90초라 했지만 방장 화면에서는 112초 → 짝이 안 맞음
        assertThat(lap(a, race, "SELF", "pa", key, "90.000").body().path("verified").asBoolean()).isFalse();
        assertThat(lap(host, race, "HOST", "pa", null, "112.000").body().path("verified").asBoolean()).isFalse();
        JsonNode r = row(finish(host, race).body(), a);
        assertThat(r.path("finished").asBoolean()).isFalse();
        assertThat(r.path("verifiedLaps").asInt()).isEqualTo(1);
        assertThat(r.path("position").isNull()).isTrue();
        assertThat(r.path("points").asInt()).isZero();
    }

    @Test
    void 서킷_최소_랩보다_빠른_랩은_거절되고_세지_않는다() throws Exception {
        Who host = join(), a = join();
        String key = "best:f1-ferrari:monaco";
        UUID race = race(host, "monaco", 1, "ph", List.of("pa"));
        startedAgo(race, 300);
        assertThat(lap(a, race, "SELF", "pa", key, "30.000").status()).isEqualTo(400);
        assertThat(lap(host, race, "HOST", "pa", null, "30.100").status()).isEqualTo(400);
        assertThat(lap(host, race, "SELF", "ph", key, "30.100").status()).isEqualTo(400);
        // 손님은 한 번도 받아들여진 보고가 없어 피어가 묶이지 않았다 → 결과 줄 없음, 방장은 미완주
        JsonNode results = finish(host, race).body();
        assertThat(results.size()).isEqualTo(1);
        assertThat(row(results, host).path("finished").asBoolean()).isFalse();
    }

    @Test
    void 랩_합이_판_시간보다_길면_완주로_치지_않는다() throws Exception {
        Who host = join(), a = join();
        String key = "best:f1-ferrari:suzuka";
        UUID race = race(host, "suzuka", 3, "ph", List.of("pa"));
        startedAgo(race, 200);
        // 방장과 짜고 서로 맞춘 랩이라도 서버 시계(약 200초) 안에 300초를 달릴 수는 없다
        for (int i = 0; i < 3; i++) pairedLap(host, a, race, "pa", key, "100.000");
        JsonNode r = row(finish(host, race).body(), a);
        assertThat(r.path("verifiedLaps").asInt()).isEqualTo(3);
        assertThat(r.path("finished").asBoolean()).isFalse();
    }

    @Test
    void 같은_판을_다시_끝내도_결과와_끝난_시각은_그대로고_닫힌_뒤_랩은_거절() throws Exception {
        Who host = join(), a = join();
        String key = "best:f1-ferrari:monza";
        UUID race = race(host, "monza", 1, "ph", List.of("pa"));
        startedAgo(race, 200);
        pairedLap(host, a, race, "pa", key, "90.000");
        JsonNode first = finish(host, race).body();
        OffsetDateTime ended = db.sql("SELECT ended_at FROM f1_races WHERE id=?").param(race).query(OffsetDateTime.class).single();
        JsonNode again = finish(host, race).body();
        assertThat(again).isEqualTo(first);
        assertThat(db.sql("SELECT ended_at FROM f1_races WHERE id=?").param(race).query(OffsetDateTime.class).single()).isEqualTo(ended);
        assertThat(count("SELECT count(*) FROM f1_race_results WHERE race_id=?", race)).isEqualTo(2);
        assertThat(send("GET", "/api/v1/racing/f1/races/" + race + "/results", null, a).body()).isEqualTo(first);
        // 끝난 뒤 여유(CLOCK_SLACK)가 지나면 늦은 보고는 받지 않는다
        db.sql("UPDATE f1_races SET ended_at = now() - interval '10 seconds' WHERE id=?").param(race).update();
        assertThat(lap(a, race, "SELF", "pa", key, "90.000").status()).isEqualTo(400);
        // 방장이 아니면 판을 끝낼 수 없다
        assertThat(finish(a, race).status()).isEqualTo(400);
    }

    @Test
    void 끝난_직후_도착한_마지막_랩도_여유_안이면_결과에_들어간다() throws Exception {
        Who host = join(), a = join();
        String key = "best:f1-ferrari:monza";
        UUID race = race(host, "monza", 1, "ph", List.of("pa"));
        startedAgo(race, 200);
        assertThat(lap(a, race, "SELF", "pa", key, "90.000").status()).isEqualTo(200);
        assertThat(row(finish(host, race).body(), a).path("finished").asBoolean()).isFalse();
        assertThat(lap(host, race, "HOST", "pa", null, "90.100").body().path("verified").asBoolean()).isTrue();
        JsonNode r = row(send("GET", "/api/v1/racing/f1/races/" + race + "/results", null, a).body(), a);
        assertThat(r.path("finished").asBoolean()).isTrue();
        assertThat(r.path("position").asInt()).isEqualTo(1);
    }

    @Test
    void 다른_회원_피어_사칭과_목록_밖_피어는_거절한다() throws Exception {
        Who host = join(), a = join(), b = join();
        String key = "best:f1-ferrari:monza";
        UUID race = race(host, "monza", 2, "ph", List.of("pa", "pb"));
        assertThat(lap(a, race, "SELF", "pa", key, "90.000").status()).isEqualTo(200);
        assertThat(lap(b, race, "SELF", "pa", key, "90.000").status()).as("남의 피어").isEqualTo(400);
        assertThat(lap(b, race, "SELF", "ph", key, "90.000").status()).as("방장 피어").isEqualTo(400);
        assertThat(lap(b, race, "SELF", "px", key, "90.000").status()).as("목록 밖").isEqualTo(400);
        assertThat(lap(host, race, "HOST", "px", null, "90.000").status()).as("목록 밖 HOST").isEqualTo(400);
        assertThat(lap(a, race, "SELF", "pb", key, "90.000").status()).as("한 사람이 두 피어").isEqualTo(400);
        assertThat(lap(host, race, "SELF", "pb", key, "90.000").status()).as("방장이 손님 피어").isEqualTo(400);
        assertThat(lap(b, race, "SELF", "pb", key, "90.000").status()).isEqualTo(200);
        assertThat(count("SELECT count(*) FROM f1_race_entries WHERE race_id=? AND player_id IS NOT NULL", race)).isEqualTo(3);
    }

    @Test
    void 혼자_판은_완주와_순위만_있고_포인트는_0() throws Exception {
        Who solo = join();
        String key = "best:f1-ferrari:monza";
        UUID race = race(solo, "monza", 2, "solo", List.of());
        startedAgo(race, 200);
        assertThat(lap(solo, race, "SELF", "solo", key, "90.000", false).body().path("verified").asBoolean()).isTrue();
        assertThat(lap(solo, race, "SELF", "solo", key, "91.000").body().path("verified").asBoolean()).isTrue();
        JsonNode r = row(finish(solo, race).body(), solo);
        assertThat(r.path("finished").asBoolean()).isTrue();
        assertThat(r.path("position").asInt()).isEqualTo(1);
        assertThat(r.path("points").asInt()).isZero();
        // 지워진 랩(트랙 리밋)은 완주에만 세고 최고 랩에는 안 쓴다
        assertThat(db.sql("SELECT lap_time FROM f1_best_laps WHERE player_id=? AND lap_key=?").params(solo.id(), key)
                .query(BigDecimal.class).single()).isEqualByComparingTo("91.000");
    }

    @Test
    void 랩_수_없는_옛_판은_결과를_만들지_않는다() throws Exception {
        Who host = join();
        UUID race = race(host, "monza", null, null, null);
        Res r = finish(host, race);
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.body().size()).isZero();
        assertThat(send("POST", "/api/v1/racing/f1/races", Map.of("trackId", "monza", "laps", 0), host).status()).isEqualTo(400);
        assertThat(send("POST", "/api/v1/racing/f1/races", Map.of("trackId", "monza", "peers", List.of("pa")), host).status()).as("방장 피어 없음").isEqualTo(400);
    }
}
