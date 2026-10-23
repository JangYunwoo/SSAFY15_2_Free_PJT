package com.ssafy.seoulisland.racing.multi;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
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

/** 18단계: 방 REST(만들기 · 참가 · 목록 · 나 · 나가기 · 검증) + 끝난 랭킹전 보상 한 번 · 친선전 보상 없음 (실제 HTTP · PostgreSQL). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class KartRoomApiTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    @Autowired KartRoomService service;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    record Who(UUID id, String cookie) {
    }

    record Res(int status, JsonNode body) {
    }

    Res send(String method, String path, Object body, String cookie) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (cookie != null) b.header("Cookie", cookie);
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    Who join() throws Exception {
        String uid = "m" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        UUID id = UUID.fromString(json.readTree(res.body()).path("player").path("id").asString());
        db.sql("UPDATE players SET coin_balance = 500 WHERE id = ?").param(id).update();
        return new Who(id, cookie);
    }

    long coins(Who w) { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(w.id()).query(Long.class).single(); }

    /** 방을 서버 메서드로 끝까지: 둘 다 준비 → 출발 → a 먼저 3바퀴, b 나중 */
    void race(UUID roomId, Who a, Who b) {
        KartRoomMatch m = service.room(roomId);
        long now = System.currentTimeMillis();
        m.attach(a.id(), "xa", now); m.attach(b.id(), "xb", now);
        m.ready(a.id(), true); m.ready(b.id(), true); m.start(a.id(), now);
        m.tick(m.startAt);
        KartRoomMatchTest h = new KartRoomMatchTest();
        long ta = h.drive(m, a.id(), 3, 15, m.startAt, new int[] {0}, -1.4);
        long tb = h.drive(m, b.id(), 3, 12, m.startAt, new int[] {0}, 1.4);
        m.tick(Math.max(ta, tb));
        assertThat(m.phase).isEqualTo("finished");
    }

    @Test
    void 랭킹전_보상은_완주_순위대로_한_번() throws Exception {
        Who a = join(), b = join();
        Res created = send("POST", "/api/v1/kart-rooms", Map.of("kind", "RANKED", "track", "rookie", "capacity", 2), a.cookie());
        assertThat(created.status()).as(created.body().toString()).isEqualTo(200);
        UUID id = UUID.fromString(created.body().path("id").asString());
        assertThat(send("POST", "/api/v1/kart-rooms/" + id + "/join", Map.of(), b.cookie()).status()).isEqualTo(200);
        assertThat(send("GET", "/api/v1/kart-rooms/me", null, b.cookie()).body().path("id").asString()).isEqualTo(id.toString());
        assertThat(send("GET", "/api/v1/kart-rooms", null, a.cookie()).body().path("items").toString()).contains(id.toString());
        // 이미 방에 있으면 다른 방을 만들 수 없음
        assertThat(send("POST", "/api/v1/kart-rooms", Map.of("kind", "RANKED", "track", "rookie"), a.cookie()).status()).isEqualTo(409);
        race(id, a, b);
        service.settle(service.room(id));
        service.settle(service.room(id)); // 두 번 불러도 한 번
        assertThat(coins(a)).isEqualTo(600);
        assertThat(coins(b)).isEqualTo(560);
        assertThat(db.sql("SELECT count(*) FROM kart_room_results WHERE room_id=?").param(id).query(Long.class).single()).isEqualTo(2);
        assertThat(db.sql("SELECT rank FROM kart_room_results WHERE room_id=? AND player_id=?").params(id, a.id()).query(Integer.class).single()).isEqualTo(1);
        // 같은 방 결과를 다시 쓰려 해도 유일 제약 → 보상 그대로
        KartRoomMatch m = service.room(id);
        m.settled = false;
        service.settle(m);
        assertThat(coins(a)).isEqualTo(600);
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='GAME_REWARD'").param(a.id()).query(Long.class).single()).isEqualTo(1);
    }

    @Test
    void 랭킹전에서_상대가_나가_혼자_완주하면_보상_없음() throws Exception {
        Who a = join(), b = join();
        UUID id = UUID.fromString(send("POST", "/api/v1/kart-rooms", Map.of("kind", "RANKED", "track", "rookie", "capacity", 2), a.cookie()).body().path("id").asString());
        assertThat(send("POST", "/api/v1/kart-rooms/" + id + "/join", Map.of(), b.cookie()).status()).isEqualTo(200);
        KartRoomMatch m = service.room(id);
        long now = System.currentTimeMillis();
        m.attach(a.id(), "xa", now); m.attach(b.id(), "xb", now);
        m.ready(a.id(), true); m.ready(b.id(), true); m.start(a.id(), now);
        m.tick(m.startAt);
        m.leave(b.id(), m.startAt + 10); // 출발하자마자 b 가 나감 (부계정 · 짠 상대)
        long ta = new KartRoomMatchTest().drive(m, a.id(), 3, 15, m.startAt, new int[] {0}, -1.4);
        m.tick(ta);
        assertThat(m.phase).isEqualTo("finished");
        service.settle(m);
        assertThat(coins(a)).isEqualTo(500);
        assertThat(coins(b)).isEqualTo(500);
        assertThat(db.sql("SELECT count(*) FROM kart_room_results WHERE room_id=?").param(id).query(Long.class).single()).isEqualTo(2); // 기록은 남김
        assertThat(db.sql("SELECT sum(awarded_coins) FROM kart_room_results WHERE room_id=?").param(id).query(Long.class).single()).isZero();
    }

    @Test
    void 랭킹전_보상도_하루_게임_보상_한도_안에서만() throws Exception {
        Who a = join(), b = join();
        db.sql("INSERT INTO coin_transactions(player_id, amount, balance_after, reason_type) VALUES (?, 2970, 500, 'GAME_REWARD')").param(a.id()).update();
        UUID id = UUID.fromString(send("POST", "/api/v1/kart-rooms", Map.of("kind", "RANKED", "track", "rookie", "capacity", 2), a.cookie()).body().path("id").asString());
        send("POST", "/api/v1/kart-rooms/" + id + "/join", Map.of(), b.cookie());
        race(id, a, b);
        service.settle(service.room(id));
        assertThat(coins(a)).isEqualTo(530); // 1등 100 → 남은 30
        assertThat(coins(b)).isEqualTo(560);
        assertThat(db.sql("SELECT awarded_coins FROM kart_room_results WHERE room_id=? AND player_id=?").params(id, a.id()).query(Long.class).single()).isEqualTo(30);
    }

    @Test
    void 아이템전은_보상_없이_결과만_기록전_랭킹과_분리() throws Exception {
        Who a = join(), b = join();
        long races = db.sql("SELECT count(*) FROM kart_races WHERE player_id IN (?, ?)").params(a.id(), b.id()).query(Long.class).single();
        UUID id = UUID.fromString(send("POST", "/api/v1/kart-rooms", Map.of("kind", "ITEM", "track", "rookie"), a.cookie()).body().path("id").asString());
        send("POST", "/api/v1/kart-rooms/" + id + "/join", Map.of(), b.cookie());
        race(id, a, b);
        service.settle(service.room(id));
        assertThat(coins(a)).isEqualTo(500);
        assertThat(db.sql("SELECT count(*) FROM kart_room_results WHERE room_id=? AND kind='ITEM'").param(id).query(Long.class).single()).isEqualTo(2);
        // 기록전 랭킹(kart_races)은 그대로
        assertThat(db.sql("SELECT count(*) FROM kart_races WHERE player_id IN (?, ?)").params(a.id(), b.id()).query(Long.class).single()).isEqualTo(races);
    }

    @Test
    void 친선전은_가진_모델_성능_배율_보상_없음_잘못된_요청은_400() throws Exception {
        Who a = join(), b = join();
        assertThat(send("POST", "/api/v1/kart-rooms", Map.of("kind", "DRAG", "track", "rookie"), a.cookie()).status()).isEqualTo(400);
        assertThat(send("POST", "/api/v1/kart-rooms", Map.of("kind", "RANKED", "track", "moon"), a.cookie()).status()).isEqualTo(400);
        assertThat(send("POST", "/api/v1/kart-rooms", Map.of("kind", "FRIENDLY", "track", "rookie", "modelCode", "sports-elite"), a.cookie()).status()).isEqualTo(400); // 안 가진 모델
        Res created = send("POST", "/api/v1/kart-rooms", Map.of("kind", "FRIENDLY", "track", "technical", "modelCode", "open-common"), a.cookie());
        assertThat(created.status()).as(created.body().toString()).isEqualTo(200);
        UUID id = UUID.fromString(created.body().path("id").asString());
        assertThat(created.body().path("players").get(0).path("factor").asDouble()).isEqualTo(1.0);
        send("POST", "/api/v1/kart-rooms/" + id + "/join", Map.of(), b.cookie());
        race(id, a, b);
        service.settle(service.room(id));
        assertThat(coins(a)).isEqualTo(500);
        assertThat(db.sql("SELECT sum(awarded_coins) FROM kart_room_results WHERE room_id=?").param(id).query(Long.class).single()).isZero();
        // 나가기
        Who c = join();
        UUID other = UUID.fromString(send("POST", "/api/v1/kart-rooms", Map.of("kind", "RANKED", "track", "speed"), c.cookie()).body().path("id").asString());
        assertThat(send("POST", "/api/v1/kart-rooms/" + other + "/leave", null, c.cookie()).status()).isEqualTo(200);
        assertThat(send("GET", "/api/v1/kart-rooms/me", null, c.cookie()).status()).isEqualTo(204);
        assertThat(send("GET", "/api/v1/kart-rooms", null, null).status()).isEqualTo(401);
    }
}
