package com.ssafy.seoulisland.duckboat;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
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

/** 오리배 멀티 ③·⑥: 방 REST(빠른 참가 · 나 · 나가기 · 로그인) + 끝난 판의 순위 보상 한 번 · 혼자 판 보상 없음 · 하루 한도 (실제 HTTP · PostgreSQL). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class DuckboatApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    @Autowired DuckboatService service;
    @Autowired DuckboatResults results;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String cookie, String csrfHeader, String csrfToken) {}
    record Res(int status, JsonNode body) {}

    Res send(String method, String path, Object body, String cookie) throws Exception { return send(method, path, body, cookie, null); }
    Res send(String method, String path, Object body, Who who) throws Exception { return send(method, path, body, who.cookie(), who); }
    Res send(String method, String path, Object body, String cookie, Who who) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (cookie != null) b.header("Cookie", cookie);
        if (who != null && who.csrfHeader() != null) b.header(who.csrfHeader(), who.csrfToken()); // /api/v1/duckboat/** 는 CSRF 검사 (SecurityConfig)
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }
    Who join() throws Exception {
        String uid = "d" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), (String) null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        UUID id = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        db.sql("UPDATE players SET coin_balance = 500 WHERE id = ?").param(id).update();
        JsonNode csrf = send("GET", "/api/v1/auth/csrf", null, cookie).body();
        return new Who(id, cookie, csrf.path("headerName").asString(), csrf.path("token").asString());
    }
    long coins(Who w) { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(w.id()).query(Long.class).single(); }

    /** REST 로 같은 방에 모인 뒤, 그 방을 스케줄러에서 떼어 내 시뮬레이션 시간으로 끝까지 (a 빠르게 · b 느리게). */
    DuckboatMatch race(List<Who> who, long[] gapMs) throws Exception {
        UUID id = null;
        for (Who w : who) { var r = send("POST", "/api/v1/duckboat/quick", Map.of(), w); assertThat(r.status()).as(r.body().toString()).isEqualTo(200); UUID got = UUID.fromString(r.body().path("id").asString()); if (id == null) id = got; assertThat(got).isEqualTo(id); }
        DuckboatMatch m = service.rooms.remove(id); // 실제 시간으로 도는 @Scheduled tick 과 섞이지 않게
        long now = System.currentTimeMillis();
        for (Who w : who) m.attach(w.id(), "s-" + w.id(), now);
        m.start(m.host, now); now = m.startsAt; m.tick(now);
        long[] next = new long[who.size()], seq = new long[who.size()];
        while (!m.phase.equals("finished") && now < m.endsAt + 1000) {
            now += 50;
            for (int i = 0; i < who.size(); i++) if (now >= next[i]) { m.tap(who.get(i).id(), ++seq[i], now); next[i] = now + gapMs[i]; }
            m.tick(now);
        }
        assertThat(m.phase).isEqualTo("finished");
        return m;
    }
    long rankOf(DuckboatMatch m, Who w) { return m.results.stream().filter(r -> r.get("player").equals(w.id())).mapToLong(r -> (int) r.get("rank")).findFirst().orElseThrow(); }
    long expected(long rank) { return rank <= 3 ? new long[] {60, 40, 20}[(int) rank - 1] : 0; }

    @Test
    void 두_명_이상_판은_1에서_3등에게_순위_보상을_한_번만() throws Exception {
        Who a = join(), b = join();
        DuckboatMatch m = race(List.of(a, b), new long[] {140, 260});
        long ra = rankOf(m, a), rb = rankOf(m, b);
        results.settle(m);
        results.settle(m); // 두 번 불러도 한 번
        assertThat(coins(a)).isEqualTo(500 + expected(ra));
        assertThat(coins(b)).isEqualTo(500 + expected(rb));
        m.settled = false; results.settle(m); // 저장된 판을 다시 정산해도 (room, player) 유일이라 그대로
        assertThat(coins(a)).isEqualTo(500 + expected(ra));
        assertThat(db.sql("SELECT count(*) FROM duckboat_room_results WHERE room_id=?").param(m.id).query(Long.class).single()).isEqualTo(2);
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='GAME_REWARD'").param(a.id()).query(Long.class).single()).isEqualTo(expected(ra) > 0 ? 1 : 0);
        assertThat(db.sql("SELECT humans FROM duckboat_room_results WHERE room_id=? AND player_id=?").params(m.id, a.id()).query(Integer.class).single()).isEqualTo(2);
    }

    @Test
    void 혼자_봇이랑만_달린_판은_기록만_남고_보상은_없음() throws Exception {
        Who a = join();
        DuckboatMatch m = race(List.of(a), new long[] {140});
        results.settle(m);
        assertThat(coins(a)).isEqualTo(500);
        assertThat(m.results.get(0).get("coins")).isEqualTo(0L);
        assertThat(db.sql("SELECT awarded_coins FROM duckboat_room_results WHERE room_id=? AND player_id=?").params(m.id, a.id()).query(Long.class).single()).isZero();
    }

    @Test
    void 하루_게임_보상_한도로_줄면_줄어든_금액을_결과에_적음() throws Exception {
        Who a = join(), b = join();
        db.sql("INSERT INTO coin_transactions(player_id, amount, balance_after, reason_type) VALUES (?, 2990, 500, 'GAME_REWARD')").param(a.id()).update();
        DuckboatMatch m = race(List.of(a, b), new long[] {120, 400});
        long ra = rankOf(m, a);
        assertThat(ra).as("빠르게 누른 a 는 3등 안").isLessThanOrEqualTo(3);
        results.settle(m);
        assertThat(coins(a)).isEqualTo(510); // 남은 한도 10
        Map<String, Object> mine = m.results.stream().filter(r -> r.get("player").equals(a.id())).findFirst().orElseThrow();
        assertThat(mine.get("coins")).isEqualTo(10L);
    }

    @Test
    void 로그인해야_하고_방이_없으면_204_나가면_다시_빠른_참가() throws Exception {
        assertThat(send("GET", "/api/v1/duckboat/me", null, (String) null).status()).isEqualTo(401);
        assertThat(send("POST", "/api/v1/duckboat/quick", Map.of(), (String) null).status()).as("로그인 없이 · CSRF 없이 막힘").isIn(401, 403);
        Who a = join();
        assertThat(send("POST", "/api/v1/duckboat/quick", Map.of(), a.cookie()).status()).as("CSRF 토큰 없이").isEqualTo(403);
        assertThat(send("GET", "/api/v1/duckboat/me", null, a.cookie()).status()).isEqualTo(204);
        var room = send("POST", "/api/v1/duckboat/quick", Map.of(), a);
        String id = room.body().path("id").asString();
        assertThat(room.body().path("phase").asString()).isEqualTo("waiting");
        assertThat(send("GET", "/api/v1/duckboat/me", null, a.cookie()).body().path("id").asString()).isEqualTo(id);
        assertThat(send("GET", "/api/v1/duckboat/rooms", null, a.cookie()).body().path("items").toString()).contains(id);
        assertThat(send("POST", "/api/v1/duckboat/rooms/" + id + "/leave", Map.of(), a).status()).isEqualTo(200);
        assertThat(send("GET", "/api/v1/duckboat/me", null, a.cookie()).status()).isEqualTo(204);
    }
}
