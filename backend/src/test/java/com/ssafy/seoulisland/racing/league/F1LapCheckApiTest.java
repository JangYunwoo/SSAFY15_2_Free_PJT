package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.HashMap;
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

/** S9: F1 그랑프리 방장 보고 × 본인 보고 교차 검증 · 방장 · 혼자 랩은 서버 시간 · 서킷별 최소 랩 · 검증된 기록만 순위. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class F1LapCheckApiTest {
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
        String uid = "f" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        UUID id = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        var csrf = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/csrf")).header("Cookie", cookie).GET().build(), HttpResponse.BodyHandlers.ofString());
        JsonNode c = json.readTree(csrf.body());
        return new Who(id, uid, cookie, c.path("headerName").asString(), c.path("token").asString());
    }

    UUID race(Who host, String track) throws Exception {
        Res r = send("POST", "/api/v1/racing/f1/races", Map.of("trackId", track), host);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        return UUID.fromString(r.body().path("raceId").asString());
    }

    Res lap(Who who, UUID race, String source, String peer, String key, String lap) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("source", source);
        body.put("peerId", peer);
        body.put("lap", new BigDecimal(lap));
        if (key != null) body.put("lapKey", key);
        return send("POST", "/api/v1/racing/f1/races/" + race + "/laps", body, who);
    }

    Boolean bestVerified(Who who, String key) {
        return db.sql("SELECT verified FROM f1_best_laps WHERE player_id=? AND lap_key=?").params(who.id(), key).query(Boolean.class).optional().orElse(null);
    }

    @Test
    void 방장_보고와_본인_보고가_0점5초_안이면_검증되고_순위에_나온다() throws Exception {
        Who host = join(), guest = join();
        UUID race = race(host, "monza");
        String key = "best:f1-ferrari:monza";
        // 본인 랩이 먼저 PUT 으로 저장돼도(검증 안 됨) 짝이 맞으면 verified
        assertThat(send("PUT", "/api/v1/racing/f1/best-laps", Map.of("key", key, "lap", 83.412), guest).status()).isEqualTo(204);
        assertThat(bestVerified(guest, key)).isFalse();
        Res self = lap(guest, race, "SELF", "peer-guest", key, "83.412");
        assertThat(self.status()).as(self.body().toString()).isEqualTo(200);
        assertThat(self.body().path("verified").asBoolean()).isFalse();
        Res byHost = lap(host, race, "HOST", "peer-guest", null, "83.701");
        assertThat(byHost.body().path("verified").asBoolean()).isTrue();
        assertThat(bestVerified(guest, key)).isTrue();

        Res ranking = send("GET", "/api/v1/racing/f1/rankings?key=" + key + "&size=50", null, guest);
        assertThat(ranking.body().toString()).contains(guest.nick());
    }

    @Test
    void 오차가_크면_검증되지_않고_순위에서_빠진다() throws Exception {
        Who host = join(), guest = join();
        UUID race = race(host, "spa");
        String key = "best:f1-mclaren:spa";
        lap(host, race, "HOST", "p2", null, "110.000");
        Res self = lap(guest, race, "SELF", "p2", key, "105.900");
        assertThat(self.body().path("verified").asBoolean()).isFalse();
        send("PUT", "/api/v1/racing/f1/best-laps", Map.of("key", key, "lap", 105.9), guest);
        assertThat(bestVerified(guest, key)).isFalse();
        assertThat(send("GET", "/api/v1/racing/f1/rankings?key=" + key, null, guest).body().toString()).doesNotContain(guest.nick());
    }

    /** 판을 만든 시각을 seconds 초 전으로 (서버 시간 검사용) */
    void startedAgo(UUID race, int seconds) {
        db.sql("UPDATE f1_races SET created_at = now() - make_interval(secs => ?) WHERE id=?").params(seconds, race).update();
    }

    @Test
    void 방장_자기_랩은_서버_시간으로_검증된다() throws Exception {
        Who host = join(), guest = join();
        UUID race = race(host, "suzuka");
        String key = "best:f1-ferrari:suzuka";
        startedAgo(race, 100);
        lap(host, race, "HOST", "p-host", null, "95.000");
        assertThat(lap(host, race, "SELF", "p-host", key, "95.000").body().path("verified").asBoolean()).isTrue();
        assertThat(bestVerified(host, key)).isTrue();
        // 남은 시간(약 5초)보다 긴 랩은 검증 안 됨
        assertThat(lap(host, race, "SELF", "p-host", key, "94.000").body().path("verified").asBoolean()).isFalse();
        // 다른 사람 랩은 그대로 교차 검증
        assertThat(lap(guest, race, "SELF", "p-guest", key, "96.000").body().path("verified").asBoolean()).isFalse();
        assertThat(lap(host, race, "HOST", "p-guest", null, "96.200").body().path("verified").asBoolean()).isTrue();
        assertThat(send("GET", "/api/v1/racing/f1/rankings?key=" + key + "&size=50", null, host).body().toString())
                .contains(host.nick()).contains(guest.nick());
    }

    @Test
    void 혼자_달린_랩은_지난_서버_시간_안이면_검증된다() throws Exception {
        Who solo = join();
        String key = "best:f1-ferrari:monza";
        UUID race = race(solo, "monza");
        startedAgo(race, 170);
        assertThat(lap(solo, race, "SELF", "solo", key, "84.000").body().path("verified").asBoolean()).isTrue();
        assertThat(lap(solo, race, "SELF", "solo", key, "83.500").body().path("verified").asBoolean()).isTrue();
        // 두 랩(167.5초)으로 지난 시간을 다 씀 → 세 번째 랩은 거절 (같은 시간을 두 번 못 씀)
        assertThat(lap(solo, race, "SELF", "solo", key, "82.000").body().path("verified").asBoolean()).isFalse();
        assertThat(db.sql("SELECT lap_time FROM f1_best_laps WHERE player_id=? AND lap_key=?").params(solo.id(), key)
                .query(BigDecimal.class).single()).isEqualByComparingTo("83.500");
        assertThat(send("GET", "/api/v1/racing/f1/rankings?key=" + key + "&size=50", null, solo).body().toString()).contains(solo.nick());
    }

    @Test
    void 혼자_달린_판을_막_열고_낸_랩은_거절된다() throws Exception {
        Who solo = join();
        String key = "best:f1-ferrari:spa";
        UUID race = race(solo, "spa");
        Res r = lap(solo, race, "SELF", "solo", key, "100.000");
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.body().path("verified").asBoolean()).isFalse();
        assertThat(bestVerified(solo, key)).isNull();
        assertThat(send("GET", "/api/v1/racing/f1/rankings?key=" + key + "&size=50", null, solo).body().toString()).doesNotContain(solo.nick());
    }

    @Test
    void 서킷_최소_랩_아래는_거절하고_방장만_HOST_남의_피어는_못_쓴다() throws Exception {
        Who host = join(), a = join(), b = join();
        UUID race = race(host, "monaco"); // 3.3km → 33초
        assertThat(lap(host, race, "HOST", "pa", null, "30.000").status()).isEqualTo(400);
        assertThat(send("PUT", "/api/v1/racing/f1/best-laps", Map.of("key", "best:f1-ferrari:monaco", "lap", 25.0), a).status()).isEqualTo(400);
        assertThat(lap(a, race, "HOST", "pa", null, "75.000").status()).isEqualTo(400);
        assertThat(lap(a, race, "SELF", "pa", "best:f1-ferrari:monaco", "75.000").status()).isEqualTo(200);
        assertThat(lap(b, race, "SELF", "pa", "best:f1-ferrari:monaco", "75.100").status()).as("다른 사람 피어").isEqualTo(400);
        assertThat(lap(a, race, "SELF", "pa", "best:f1-ferrari:monza", "85.000").status()).as("다른 서킷 키").isEqualTo(400);
        assertThat(send("POST", "/api/v1/racing/f1/races", Map.of("trackId", "nowhere"), host).status()).isEqualTo(400);
    }

    @Test
    void 최소_랩_표() {
        assertThat(F1LapCheckService.minLap("monaco")).isEqualByComparingTo("33.000");
        assertThat(F1LapCheckService.minLap("spa")).isEqualByComparingTo("70.000");
        assertThat(F1LapCheckService.minLap("test")).isEqualByComparingTo("20");
        assertThat(F1LapCheckService.minLap("nope")).isNull();
    }
}
