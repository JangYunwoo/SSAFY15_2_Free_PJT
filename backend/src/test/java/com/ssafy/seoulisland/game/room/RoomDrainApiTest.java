package com.ssafy.seoulisland.game.room;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 배포 drain (S8, 실제 HTTP · WebSocket · PostgreSQL, 인스턴스 색 blue):
 * 방 입장 응답의 소켓 주소에 색 · 색이 박힌 주소와 예전 주소 둘 다 붙음 · 내부 API 는 worker 자격만 ·
 * drain 중 새 방 503 · 점검 종료 보상은 한 사람 한 번.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "app.instance-color=blue")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@DirtiesContext
class RoomDrainApiTest {
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired RoomDrain drain;
    @Autowired RoomDrainRewards rewards;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    static final Map<String, String> WORKER = Map.of("X-Worker-Id", "test-worker", "X-Worker-Secret", "test-worker-secret");

    record Who(UUID id, String cookie, Map<String, String> csrf) {
    }

    record Res(int status, JsonNode body) {
    }

    Res send(String method, String path, Object body, String cookie, Map<String, String> headers) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).timeout(Duration.ofSeconds(30)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (cookie != null) b.header("Cookie", cookie);
        headers.forEach(b::header);
        var res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(res.statusCode(), res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body()));
    }

    Res send(String method, String path, Object body, String cookie) throws Exception {
        return send(method, path, body, cookie, Map.of());
    }

    Who member() throws Exception {
        String uid = "d" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        JsonNode csrf = send("GET", "/api/v1/auth/csrf", null, cookie).body(); // /api/v1/soccer/** 는 CSRF 검사
        return new Who(UUID.fromString(json.readTree(res.body()).path("player").path("id").asString()), cookie,
                Map.of(csrf.path("headerName").asString(), csrf.path("token").asString()));
    }

    class Client extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        WebSocketSession session;

        Client open(String cookie, String path) throws Exception {
            WebSocketHttpHeaders h = new WebSocketHttpHeaders();
            h.add("Cookie", cookie);
            h.add("Origin", "http://localhost:5173");
            session = new StandardWebSocketClient().execute(this, h, URI.create("ws://localhost:" + port + path)).get(5, TimeUnit.SECONDS);
            return this;
        }

        JsonNode await(String type) throws Exception {
            long until = System.currentTimeMillis() + 5_000;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(100, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").stringValue())) return m;
            }
            throw new AssertionError(type + " 메시지가 오지 않았어요");
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) {
            inbox.add(json.readTree(message.getPayload()));
        }
    }

    long drainRewards(UUID player) {
        return jdbc.queryForObject("""
                SELECT count(*) FROM coin_transactions t JOIN business_operations o ON o.id = t.business_operation_id
                WHERE t.player_id = ? AND o.operation_type = 'ROOM_DRAIN_REWARD'
                """, Long.class, player);
    }

    @Test
    void 색이_박힌_소켓_주소_drain_거절_점검_종료_보상() throws Exception {
        Who a = member(), b = member();
        Res made = send("POST", "/api/v1/soccer/rooms", Map.of("name", "drain 축구", "capacity", 2), a.cookie(), a.csrf());
        assertThat(made.status()).as(made.body().toString()).isEqualTo(200);
        String id = made.body().path("id").asString();
        assertThat(made.body().path("ws").asString()).isEqualTo("/ws/blue/soccer/" + id);
        Res joined = send("POST", "/api/v1/soccer/rooms/" + id + "/join", Map.of(), b.cookie(), b.csrf());
        assertThat(joined.body().path("ws").asString()).isEqualTo("/ws/blue/soccer/" + id);
        assertThat(send("GET", "/api/v1/soccer/me", null, a.cookie()).body().path("ws").asString()).isEqualTo("/ws/blue/soccer/" + id);

        // 색이 박힌 주소 · 예전 주소 둘 다 받는다
        Client prefixed = new Client().open(a.cookie(), "/ws/blue/soccer/" + id);
        assertThat(prefixed.await("welcome").path("room").path("id").asString()).isEqualTo(id);
        Client plain = new Client().open(b.cookie(), "/ws/soccer/" + id);
        assertThat(plain.await("welcome").path("room").path("id").asString()).isEqualTo(id);

        // 내부 API: worker 자격이 없으면 401
        assertThat(send("POST", "/api/internal/v1/drain", null, a.cookie()).status()).isEqualTo(401);
        assertThat(send("GET", "/api/internal/v1/drain/status", null, null).status()).isEqualTo(401);
        Res status = send("GET", "/api/internal/v1/drain/status", null, null, WORKER);
        assertThat(status.status()).isEqualTo(200);
        assertThat(status.body().path("color").asString()).isEqualTo("blue");
        assertThat(status.body().path("draining").asBoolean()).isFalse();

        Res begun = send("POST", "/api/internal/v1/drain", null, null, WORKER);
        assertThat(begun.status()).isEqualTo(200);
        assertThat(begun.body().path("draining").asBoolean()).isTrue();
        assertThat(begun.body().path("rooms").asInt()).isGreaterThanOrEqualTo(1);
        assertThat(begun.body().path("games").path("soccer").asInt()).isGreaterThanOrEqualTo(1);

        Who c = member();
        Res refused = send("POST", "/api/v1/soccer/rooms", Map.of("name", "새 방", "capacity", 2), c.cookie(), c.csrf());
        assertThat(refused.status()).isEqualTo(503);
        assertThat(refused.body().path("code").asString()).isEqualTo("ROOMS_DRAINING");

        // 시간이 다 됨 → 점검 종료 + 보상 한 번
        long before = jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, a.id());
        drain.endAll();
        assertThat(drain.status()).containsEntry("rooms", 0);
        assertThat(drainRewards(a.id())).isEqualTo(1);
        assertThat(drainRewards(b.id())).isEqualTo(1);
        long after = jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, a.id());
        assertThat(after).isEqualTo(before + 20);
        rewards.pay("soccer", UUID.fromString(id), a.id()); // 같은 방 · 사람 다시 → 그대로
        assertThat(drainRewards(a.id())).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, a.id())).isEqualTo(after);
        rewards.pay("soccer", UUID.fromString(id), UUID.randomUUID()); // 회원이 아닌 번호(봇)는 건너뜀
        prefixed.session.close();
        plain.session.close();
    }
}
