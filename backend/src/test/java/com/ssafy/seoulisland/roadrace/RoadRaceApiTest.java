package com.ssafy.seoulisland.roadrace;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.KartTickets;
import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 실제 HTTP · 세션 · PostgreSQL 로 도로 레이스 저장 · 보상 · 같은 raceId 중복 보상 방지 · 동시 요청 · 기록. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RoadRaceApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;

    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    String cookie;
    UUID player;

    record Res(int status, JsonNode body) {
        String code() { return body.path("code").asString(); }
    }

    @BeforeEach
    void login() throws Exception {
        String uid = UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        assertThat(send("POST", "/api/v1/auth/signup", null, json.writeValueAsString(
                Map.of("loginId", "r" + uid, "password", "testpassword1", "nickname", uid)), null).status()).isEqualTo(201);
        var req = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "r" + uid, "password", "testpassword1")))).build();
        var res = http.send(req, HttpResponse.BodyHandlers.ofString());
        cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION="))
                .map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        player = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        db.sql("UPDATE players SET coin_balance = 1000 WHERE id = ?").param(player).update();
    }

    Res send(String method, String path, String key, String body, String sessionCookie) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30))
                .header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
        if (key != null) b.header("Idempotency-Key", key);
        if (sessionCookie != null) b.header("Cookie", sessionCookie);
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    /** 정직한 판: 완주 시간에 맞춰 출발 티켓을 먼저 넣고 낸다 */
    Res post(String key, Map<String, Object> body) throws Exception {
        KartTickets.issueRoad(db, player, UUID.fromString((String) body.get("raceId")), (String) body.get("courseId"), body.get("finishTime"));
        return raw(key, body);
    }

    /** 출발 티켓 없이 그대로 */
    Res raw(String key, Map<String, Object> body) throws Exception {
        return send("POST", "/api/v1/road-races", key, json.writeValueAsString(body), cookie);
    }

    Res start(UUID raceId, String course) throws Exception {
        return send("POST", "/api/v1/road-races/start", null, json.writeValueAsString(Map.of("raceId", raceId.toString(), "courseId", course)), cookie);
    }

    void backdate(UUID raceId, int seconds) {
        db.sql("UPDATE road_race_tickets SET started_at = started_at - make_interval(secs => ?) WHERE race_id=?").params(seconds, raceId).update();
    }

    static Map<String, Object> race(UUID id, String course, long step) {
        Map<String, Object> m = RoadRaceRulesTest.finished(course);
        m.put("raceId", id.toString());
        m.put("vehicleModelCode", "open-common"); // 손님도 가진 기본 차
        RoadRaceCourses.Course c = RoadRaceCourses.get(course);
        List<BigDecimal> splits = new ArrayList<>();
        for (int i = 1; i <= c.checkpoints(); i++) splits.add(BigDecimal.valueOf(i * step));
        m.put("splits", splits);
        m.put("finishTime", splits.get(splits.size() - 1));
        return m;
    }

    long balance() { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single(); }

    long count(String sql) { return db.sql(sql).param(player).query(Long.class).single(); }

    @Test
    void 완주_보상_재전송_충돌_기록() throws Exception {
        UUID id = UUID.randomUUID();
        Res first = post("k1", race(id, "hongdae", 2)); // 12초 → 50 + 22
        assertThat(first.status()).as(first.body().toString()).isEqualTo(200);
        assertThat(first.body().path("replay").asBoolean()).isFalse();
        assertThat(first.body().path("reward").path("awardedCoins").asLong()).isEqualTo(72);
        assertThat(first.body().path("records").path("newBest").asBoolean()).isTrue();
        assertThat(balance()).isEqualTo(1072);
        // 같은 키·같은 본문 → replay, 보상 다시 없음
        Res again = post("k1", race(id, "hongdae", 2));
        assertThat(again.body().path("replay").asBoolean()).isTrue();
        assertThat(again.body().path("reward")).isEqualTo(first.body().path("reward"));
        // 다른 키 · 같은 raceId · 같은 본문 → replay (같은 raceId 중복 보상 방지)
        assertThat(post("k2", race(id, "hongdae", 2)).body().path("replay").asBoolean()).isTrue();
        // 같은 raceId · 다른 본문 → 409
        assertThat(post("k3", race(id, "hongdae", 3)).status()).isEqualTo(409);
        assertThat(balance()).isEqualTo(1072);
        assertThat(count("SELECT count(*) FROM road_races WHERE player_id=?")).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='GAME_REWARD'")).isEqualTo(1);
        // 느린 완주는 새 기록 아님 · 미완주는 0 코인
        JsonNode slow = post("k4", race(UUID.randomUUID(), "hongdae", 4)).body();
        assertThat(slow.path("records").path("newBest").asBoolean()).isFalse();
        assertThat(slow.path("records").path("bestTime").asDouble()).isEqualTo(12.0);
        Map<String, Object> dnf = race(UUID.randomUUID(), "hongdae", 2);
        dnf.put("finished", false);
        dnf.put("finishTime", null);
        dnf.put("splits", List.of(new BigDecimal("2"), new BigDecimal("4")));
        Res d = post("k5", dnf);
        assertThat(d.status()).as(d.body().toString()).isEqualTo(200);
        assertThat(d.body().path("reward").path("awardedCoins").asLong()).isZero();
        // 내 코스별 기록
        Res rec = send("GET", "/api/v1/road-races/records", null, null, cookie);
        assertThat(rec.body().path("records").get(0).path("courseId").asString()).isEqualTo("hongdae");
        assertThat(rec.body().path("records").get(0).path("races").asInt()).isEqualTo(3);
        assertThat(rec.body().path("records").get(0).path("finishes").asInt()).isEqualTo(2);
    }

    @Test
    void 순간이동_구간과_잘못된_요청은_400_비회원은_401() throws Exception {
        Map<String, Object> tp = race(UUID.randomUUID(), "riverside", 3);
        @SuppressWarnings("unchecked") List<BigDecimal> s = (List<BigDecimal>) tp.get("splits");
        s.set(4, s.get(3).add(new BigDecimal("0.05")));
        Res r = post("t1", tp);
        assertThat(r.status()).isEqualTo(400);
        assertThat(r.code()).isEqualTo("INVALID_RACE_RESULT");
        assertThat(post(null, race(UUID.randomUUID(), "hongdae", 2)).code()).isEqualTo("INVALID_IDEMPOTENCY_KEY");
        assertThat(send("POST", "/api/v1/road-races", "g1", json.writeValueAsString(race(UUID.randomUUID(), "hongdae", 2)), null).status()).isEqualTo(401);
        // 가지고 있지 않은 성능 모델(경차 일반)로 낸 기록은 거절 (랭킹 공정성)
        Map<String, Object> notOwned = race(UUID.randomUUID(), "hongdae", 2);
        notOwned.put("vehicleModelCode", "kei-common");
        Res no = post("t2", notOwned);
        assertThat(no.status()).isEqualTo(400);
        assertThat(no.body().path("fieldErrors").get(0).path("field").asString()).isEqualTo("vehicleModelCode");
        assertThat(balance()).isEqualTo(1000);
    }

    // ---- 출발 티켓: 콘솔에서 새 raceId 로 결과만 지어 보내 매번 보상 받기 막기 ----

    @Test
    void 출발_기록_없는_결과는_409_보상_없음() throws Exception {
        Res r = raw("f1", race(UUID.randomUUID(), "hongdae", 2));
        assertThat(r.status()).isEqualTo(409);
        assertThat(r.code()).isEqualTo("RACE_NOT_STARTED");
        assertThat(balance()).isEqualTo(1000);
        assertThat(count("SELECT count(*) FROM road_races WHERE player_id=?")).isZero();
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?")).isZero();
    }

    @Test
    void 출발하고_실제로_달린_만큼_지난_판만_보상_한_번() throws Exception {
        UUID id = UUID.randomUUID();
        assertThat(start(id, "hongdae").status()).isEqualTo(200);
        String startedAt = start(id, "hongdae").body().path("startedAt").asString(); // 같은 판 재시도는 처음 시각 그대로
        assertThat(startedAt).isNotBlank();
        // 방금 출발했는데 12초 완주 → 너무 빠름
        Res fast = raw("s1", race(id, "hongdae", 2));
        assertThat(fast.code()).isEqualTo("RACE_TOO_FAST");
        // 카운트다운 3초 + 12초 + 보내는 시간 1초 지난 뒤 → 저장 · 보상
        backdate(id, 16);
        Res ok = raw("s2", race(id, "hongdae", 2));
        assertThat(ok.status()).as(ok.body().toString()).isEqualTo(200);
        assertThat(ok.body().path("reward").path("awardedCoins").asLong()).isEqualTo(72);
        // 같은 키 재전송은 시간이 더 지나도 replay (티켓 검사보다 먼저)
        backdate(id, 600);
        assertThat(raw("s2", race(id, "hongdae", 2)).body().path("replay").asBoolean()).isTrue();
        // 남의 코스 티켓 · 이미 쓴 티켓은 안 됨
        UUID other = UUID.randomUUID();
        assertThat(start(other, "cityhall").status()).isEqualTo(200);
        backdate(other, 16);
        assertThat(raw("s3", race(other, "hongdae", 2)).code()).isEqualTo("RACE_NOT_STARTED");
        assertThat(balance()).isEqualTo(1072);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?")).isEqualTo(1);
    }

    @Test
    void 출발한_지_한참_지나서_낸_짧은_기록은_409() throws Exception {
        UUID id = UUID.randomUUID();
        assertThat(start(id, "hongdae").status()).isEqualTo(200);
        backdate(id, 60); // 60초 전 출발 · 12초 기록 (카운트다운 3 + 여유 20 을 넘게 남음)
        Res slow = raw("l1", race(id, "hongdae", 2));
        assertThat(slow.status()).isEqualTo(409);
        assertThat(slow.code()).isEqualTo("RACE_TOO_SLOW");
        assertThat(balance()).isEqualTo(1000);
    }

    @Test
    void 복귀_벌점은_실제로_달린_시간에서_뺀다() throws Exception {
        UUID id = UUID.randomUUID();
        assertThat(start(id, "hongdae").status()).isEqualTo(200);
        backdate(id, 9); // 기록 12초 = 달린 6초 + 복귀 2번 × 3초
        Map<String, Object> body = race(id, "hongdae", 2);
        body.put("returns", 2);
        Res r = raw("p1", body);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
    }

    @Test
    void 하루_게임_보상_한도를_넘으면_남은_만큼만() throws Exception {
        // 어제 받은 보상은 세지 않음 · 오늘 이미 2950 받음 → 남은 50
        db.sql("INSERT INTO coin_transactions(player_id, amount, balance_after, reason_type, created_at) VALUES (?, 3000, 4000, 'GAME_REWARD', now() - interval '2 days')").param(player).update();
        db.sql("INSERT INTO coin_transactions(player_id, amount, balance_after, reason_type) VALUES (?, 2950, 3950, 'GAME_REWARD')").param(player).update();
        Res r = post("c1", race(UUID.randomUUID(), "hongdae", 2)); // 원래 72
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
        assertThat(r.body().path("reward").path("awardedCoins").asLong()).isEqualTo(50);
        assertThat(balance()).isEqualTo(1050);
        // 한도를 다 채운 뒤에는 기록만 · 0 코인 · 원장 없음
        Res none = post("c2", race(UUID.randomUUID(), "hongdae", 2));
        assertThat(none.status()).as(none.body().toString()).isEqualTo(200);
        assertThat(none.body().path("reward").path("awardedCoins").asLong()).isZero();
        assertThat(balance()).isEqualTo(1050);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?")).isEqualTo(3);
        assertThat(count("SELECT awarded_coins FROM road_races WHERE player_id=? ORDER BY created_at LIMIT 1")).isEqualTo(50);
    }

    @Test
    void 같은_raceId_동시_8건도_보상_한_번() throws Exception {
        UUID id = UUID.randomUUID();
        ExecutorService pool = Executors.newFixedThreadPool(8);
        try {
            List<Callable<Res>> jobs = new ArrayList<>();
            for (int i = 0; i < 8; i++) { String key = "c" + i; jobs.add(() -> post(key, race(id, "cityhall", 2))); }
            int ok = 0;
            for (Future<Res> f : pool.invokeAll(jobs)) { Res x = f.get(); if (x.status() == 200) ok++; else assertThat(x.status()).isEqualTo(503); }
            assertThat(ok).isPositive();
        } finally {
            pool.shutdown();
        }
        assertThat(count("SELECT count(*) FROM road_races WHERE player_id=?")).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='GAME_REWARD'")).isEqualTo(1);
        long reward = RoadRaceRules.reward(RoadRaceCourses.get("cityhall"), true, new BigDecimal("16"));
        assertThat(balance()).isEqualTo(1000 + reward);
    }
}
