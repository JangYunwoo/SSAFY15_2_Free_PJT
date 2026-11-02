package com.ssafy.seoulisland.racing.multi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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

/**
 * 6번 작업 2장: 카트 방 다인 생애 (실제 HTTP 회원 여러 명 · PostgreSQL 결과).
 * 입장 → 출발 → 완주 → 결과 → 같은 사람들 재도전, 경기 중 끊김 → 20초 안 재접속은 같은 자리 · 같은 바퀴,
 * 20초 넘으면 DNF, 대기실 이탈 · 방장 넘김, 경주 중 방장 이탈(경주 계속), 전원 이탈 → 방 정리.
 * 위치는 서버 메서드로 정해 둔 시각에 보낸다 (소켓 전송은 KartRoomTransportTest).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class KartRoomLifecycleTest {
    @LocalServerPort int port;
    @Autowired JdbcClient db;
    @Autowired JsonMapper json;
    @Autowired KartRoomService service;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    final KartRoomMatchTest driver = new KartRoomMatchTest();

    record Who(UUID id, String cookie) {
    }

    record Res(int status, JsonNode body) {
    }

    Res send(String method, String path, Object body, Who who) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (who != null) b.header("Cookie", who.cookie());
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    Who member() throws Exception {
        String uid = "l" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        return new Who(UUID.fromString(json.readTree(res.body()).path("player").path("id").asString()), cookie);
    }

    UUID open(Who host, int capacity) throws Exception {
        Res created = send("POST", "/api/v1/kart-rooms", Map.of("kind", "FRIENDLY", "track", "rookie", "capacity", capacity), host);
        assertThat(created.status()).as(created.body().toString()).isEqualTo(200);
        return UUID.fromString(created.body().path("id").asString());
    }

    void enter(UUID room, Who who) throws Exception {
        Res r = send("POST", "/api/v1/kart-rooms/" + room + "/join", Map.of(), who);
        assertThat(r.status()).as(r.body().toString()).isEqualTo(200);
    }

    /** 모두 붙고 준비 → 방장 출발 → 출발 신호 */
    KartRoomMatch start(UUID room, Who host, Who... guests) {
        KartRoomMatch m = service.room(room);
        long now = System.currentTimeMillis();
        synchronized (m) {
            m.attach(host.id(), "s-" + host.id(), now);
            m.ready(host.id(), true);
            for (Who g : guests) { m.attach(g.id(), "s-" + g.id(), now); m.ready(g.id(), true); }
            m.start(host.id(), now);
            m.tick(m.startAt);
        }
        assertThat(m.phase).isEqualTo("racing");
        return m;
    }

    long results(UUID room) {
        return db.sql("SELECT count(*) FROM kart_room_results WHERE room_id=?").param(room).query(Long.class).single();
    }

    /** 끝난 방 정산은 hub tick 의 결과 실행기가 먼저 할 수도 있다 → 행이 다 생길 때까지 */
    void settled(KartRoomMatch m, long rows) throws InterruptedException {
        service.settle(m);
        long until = System.currentTimeMillis() + 10_000;
        while (results(m.id) < rows && System.currentTimeMillis() < until) Thread.sleep(50);
        assertThat(results(m.id)).isEqualTo(rows);
    }

    @Test
    void 두_명이_입장_출발_완주_결과_뒤_같은_사람끼리_재도전() throws Exception {
        Who a = member(), b = member();
        UUID first = open(a, 2);
        enter(first, b);
        assertThat(send("GET", "/api/v1/kart-rooms/me", null, b).body().path("players").size()).isEqualTo(2);
        KartRoomMatch m = start(first, a, b);
        long ta = driver.drive(m, a.id(), 3, 15, m.startAt, new int[] {0}, -1.4);
        long tb = driver.drive(m, b.id(), 3, 12, m.startAt, new int[] {0}, 1.4);
        m.tick(Math.max(ta, tb));
        assertThat(m.phase).isEqualTo("finished");
        settled(m, 2);
        assertThat(db.sql("SELECT rank FROM kart_room_results WHERE room_id=? AND player_id=?").params(first, a.id()).query(Integer.class).single()).isEqualTo(1);
        assertThat(db.sql("SELECT rank FROM kart_room_results WHERE room_id=? AND player_id=?").params(first, b.id()).query(Integer.class).single()).isEqualTo(2);

        // 재도전: 끝난 방에 있어도 새 방을 만들고 들어갈 수 있다 (이번엔 b 가 방장)
        UUID again = open(b, 2);
        assertThat(again).isNotEqualTo(first);
        enter(again, a);
        KartRoomMatch m2 = start(again, b, a);
        long tb2 = driver.drive(m2, b.id(), 3, 15, m2.startAt, new int[] {0}, -1.4);
        long ta2 = driver.drive(m2, a.id(), 3, 12, m2.startAt, new int[] {0}, 1.4);
        m2.tick(Math.max(ta2, tb2));
        settled(m2, 2);
        assertThat(db.sql("SELECT rank FROM kart_room_results WHERE room_id=? AND player_id=?").params(again, b.id()).query(Integer.class).single()).isEqualTo(1);
        assertThat(db.sql("SELECT count(*) FROM kart_room_results WHERE player_id=?").param(a.id()).query(Long.class).single()).isEqualTo(2);
    }

    @Test
    void 끊겨도_20초_안에_다시_붙으면_같은_자리_같은_바퀴로_이어서_완주() throws Exception {
        Who a = member(), b = member();
        UUID room = open(a, 2);
        enter(room, b);
        KartRoomMatch m = start(room, a, b);
        int slot = m.players.get(b.id()).slot;
        long t1 = driver.drive(m, b.id(), 1, 15, m.startAt, new int[] {0}, 1.4);
        int lap = m.players.get(b.id()).lap, checkpoints = m.players.get(b.id()).checkpoints;
        assertThat(lap).isGreaterThanOrEqualTo(1);
        m.detach(b.id(), "s-" + b.id(), t1);
        m.tick(t1 + 10_000);
        assertThat(m.players.get(b.id()).dnf).isFalse();
        m.attach(b.id(), "s-again", t1 + 10_000);
        assertThat(m.players.get(b.id()).slot).isEqualTo(slot);
        assertThat(m.players.get(b.id()).lap).isEqualTo(lap);
        assertThat(m.players.get(b.id()).checkpoints).isEqualTo(checkpoints);
        int[] seq = {m.players.get(b.id()).lastSeq};
        long tb = driver.drive(m, b.id(), 2, 15, t1 + 10_000, seq, 1.4);
        assertThat(m.players.get(b.id()).finished).isTrue();
        long ta = driver.drive(m, a.id(), 3, 16, m.startAt, new int[] {0}, -1.4);
        m.tick(Math.max(ta, tb));
        assertThat(m.phase).isEqualTo("finished");
        settled(m, 2);
        assertThat(db.sql("SELECT dnf FROM kart_room_results WHERE room_id=? AND player_id=?").params(room, b.id()).query(Boolean.class).single()).isFalse();
    }

    @Test
    void 끊기고_20초가_지나면_DNF_다시_붙을_수_없다() throws Exception {
        Who a = member(), b = member();
        UUID room = open(a, 2);
        enter(room, b);
        KartRoomMatch m = start(room, a, b);
        m.detach(b.id(), "s-" + b.id(), m.startAt + 1000);
        m.tick(m.startAt + 1000 + KartRoomMatch.RECONNECT_MS + 1);
        assertThat(m.players.get(b.id()).dnf).isTrue();
        assertThatThrownBy(() -> m.attach(b.id(), "late", m.startAt + 30_000)).hasMessageContaining("재접속");
        long ta = driver.drive(m, a.id(), 3, 15, m.startAt, new int[] {0}, -1.4);
        m.tick(ta);
        assertThat(m.phase).isEqualTo("finished");
        settled(m, 2);
        assertThat(db.sql("SELECT dnf FROM kart_room_results WHERE room_id=? AND player_id=?").params(room, b.id()).query(Boolean.class).single()).isTrue();
    }

    @Test
    void 대기실_이탈_방장_넘김_경주중_방장_이탈은_계속_전원_이탈은_방_정리() throws Exception {
        Who a = member(), b = member(), c = member();
        UUID room = open(a, 3);
        enter(room, b);
        enter(room, c);
        // 대기실에서 c 가 나감 → 방에 둘, c 는 소속 없음
        assertThat(send("POST", "/api/v1/kart-rooms/" + room + "/leave", null, c).status()).isLessThan(300);
        assertThat(send("GET", "/api/v1/kart-rooms/me", null, c).status()).isEqualTo(204);
        assertThat(service.room(room).racers()).hasSize(2);
        // 대기실에서 방장 a 가 나갔다 다시 들어옴 → 방장은 b
        assertThat(send("POST", "/api/v1/kart-rooms/" + room + "/leave", null, a).status()).isLessThan(300);
        assertThat(service.room(room).host).isEqualTo(b.id());
        enter(room, a);
        KartRoomMatch m = start(room, b, a);
        // 경주 중 방장 b 가 나감 → b 만 DNF, 경주는 계속, a 가 완주
        assertThat(send("POST", "/api/v1/kart-rooms/" + room + "/leave", null, b).status()).isLessThan(300);
        assertThat(m.players.get(b.id()).dnf).isTrue();
        assertThat(m.phase).isEqualTo("racing");
        long ta = driver.drive(m, a.id(), 3, 15, m.startAt, new int[] {0}, -1.4);
        m.tick(ta);
        assertThat(m.phase).isEqualTo("finished");
        settled(m, 2);
        // 남은 a 도 나가면 다음 tick 에 방이 닫힌다
        assertThat(send("POST", "/api/v1/kart-rooms/" + room + "/leave", null, a).status()).isLessThan(300);
        service.tick();
        assertThatThrownBy(() -> service.room(room)).hasMessageContaining("방을 찾을 수 없어요");
        assertThat(send("GET", "/api/v1/kart-rooms/me", null, a).status()).isEqualTo(204);
    }

    @Test
    void 대기실에서_전원이_나가면_방이_닫힌다() throws Exception {
        Who a = member(), b = member();
        UUID room = open(a, 2);
        enter(room, b);
        send("POST", "/api/v1/kart-rooms/" + room + "/leave", null, b);
        send("POST", "/api/v1/kart-rooms/" + room + "/leave", null, a);
        service.tick();
        assertThatThrownBy(() -> service.room(room)).hasMessageContaining("방을 찾을 수 없어요");
        assertThat(send("GET", "/api/v1/kart-rooms", null, a).body().path("items").toString()).doesNotContain(room.toString());
    }
}
