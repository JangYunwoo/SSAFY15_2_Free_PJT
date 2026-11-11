package com.ssafy.seoulisland.minigame;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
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

/** 미니게임 랭킹: 주민마다 최고 인정 점수 하나 · 같은 점수는 먼저 낸 순 · 손님도 봄 · 로그인하면 내 순위 (실제 HTTP · PostgreSQL). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class GameRankingApiTest {
    static final String GAME = "conductor"; // 다른 테스트가 판을 남기지 않는 게임
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String nickname, String cookie) {}

    Who join() throws Exception {
        String uid = "r" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        Map<String, String> login = Map.of("loginId", "k" + uid, "password", "testpassword1");
        http.send(post("/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid)), HttpResponse.BodyHandlers.ofString());
        var res = http.send(post("/api/v1/auth/login", login), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        return new Who(UUID.fromString(json.readTree(res.body()).path("player").path("id").asString()), uid, cookie);
    }

    HttpRequest post(String path, Object body) throws Exception {
        return HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build();
    }

    /** 끝난 판 하나를 바로 넣음 (minutesAgo: 몇 분 전에 냈는지) */
    void run(Who who, String status, int score, int minutesAgo) {
        run(who, GAME, status, score, minutesAgo);
    }

    void run(Who who, String game, String status, int score, int minutesAgo) {
        db.sql("""
                INSERT INTO minigame_runs(id, player_id, game_id, seed, started_at, status, submitted_at, score)
                VALUES (?, ?, ?, 1, now() - make_interval(mins => ?) - interval '1 minute', ?, now() - make_interval(mins => ?), ?)
                """).params(UUID.randomUUID(), who.id(), game, minutesAgo, status, minutesAgo, score).update();
    }

    record Res(int status, JsonNode body) {}

    Res ranking(String game, Who who) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/games/" + game + "/rankings?size=50")).GET();
        if (who != null) b.header("Cookie", who.cookie());
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), json.readTree(res.body()));
    }

    List<String> names(JsonNode items, List<Who> among) {
        List<String> mine = among.stream().map(Who::nickname).toList(), out = new ArrayList<>();
        for (JsonNode it : items) if (mine.contains(it.path("nickname").asString())) out.add(it.path("nickname").asString());
        return out;
    }

    @Test
    void 주민마다_최고_인정_점수로_줄_세우고_같은_점수는_먼저_낸_주민이_앞() throws Exception {
        Who a = join(), b = join(), c = join(), d = join();
        run(a, "ACCEPTED", 1_450, 30);
        run(a, "ACCEPTED", 1_480, 20); // a 의 최고
        run(b, "LEGACY", 1_480, 10);   // a 와 같은 점수지만 나중
        run(c, "REJECTED", 1_499, 5);  // 거절된 판은 안 셈
        run(c, "ACCEPTED", 1_410, 5);
        run(d, "ABANDONED", 1_490, 5); // 안 낸 판도 안 셈

        Res guest = ranking(GAME, null);
        assertThat(guest.status()).as(guest.body().toString()).isEqualTo(200);
        assertThat(names(guest.body().path("items"), List.of(a, b, c, d))).containsExactly(a.nickname(), b.nickname(), c.nickname());
        assertThat(guest.body().path("me").isNull()).isTrue();
        JsonNode first = guest.body().path("items").get(0);
        assertThat(first.path("rank").asInt()).isEqualTo(1);
        assertThat(first.path("nickname").asString()).isEqualTo(a.nickname()); // 정상 상한 안의 최고 기록
        assertThat(first.path("score").asInt()).isEqualTo(1_480);

        Res asB = ranking(GAME, b);
        assertThat(asB.body().path("me").path("rank").asInt()).isEqualTo(2);
        assertThat(asB.body().path("me").path("score").asInt()).isEqualTo(1_480);
    }

    @Test
    void 기록이_없는_주민은_내_순위가_없고_정지된_계정은_빠진다() throws Exception {
        Who a = join(), banned = join();
        run(banned, "ACCEPTED", 1_500, 3);
        db.sql("UPDATE accounts SET status='SUSPENDED' WHERE id=(SELECT account_id FROM players WHERE id=?)").param(banned.id()).update();
        Res r = ranking(GAME, a);
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.body().path("me").isNull()).isTrue();
        assertThat(names(r.body().path("items"), List.of(banned))).isEmpty();
    }

    @Test
    void 홈런_기존_비정상_기록은_빼고_같은_주민의_정상_최고점으로_순위를_계산한다() throws Exception {
        Who mixed = join(), invalidOnly = join(), champion = join();
        run(mixed, "homerun", "ACCEPTED", 650, 30);
        run(mixed, "homerun", "LEGACY", 10_000, 20);
        run(mixed, "homerun", "ACCEPTED", 751, 10);
        run(invalidOnly, "homerun", "ACCEPTED", 10_000, 20);
        run(invalidOnly, "homerun", "LEGACY", 10_000, 10);
        run(champion, "homerun", "ACCEPTED", 750, 30);

        Res result = ranking("homerun", mixed);
        assertThat(result.status()).isEqualTo(200);
        assertThat(names(result.body().path("items"), List.of(mixed,invalidOnly,champion)))
                .containsExactly(champion.nickname(), mixed.nickname());
        assertThat(result.body().path("me").path("score").asInt()).isEqualTo(650);
        assertThat(ranking("homerun", invalidOnly).body().path("me").isNull()).isTrue();
        for (JsonNode item : result.body().path("items")) assertThat(item.path("score").asInt()).isLessThanOrEqualTo(750);
        // 제외는 조회 정책이며 과거 기록을 삭제하지 않는다.
        assertThat(db.sql("SELECT count(*) FROM minigame_runs WHERE player_id=? AND score>750")
                .param(mixed.id()).query(Integer.class).single()).isEqualTo(2);
    }

    @Test
    void 없는_게임은_400() throws Exception {
        assertThat(ranking("no-such-game", null).status()).isEqualTo(400);
    }
}
