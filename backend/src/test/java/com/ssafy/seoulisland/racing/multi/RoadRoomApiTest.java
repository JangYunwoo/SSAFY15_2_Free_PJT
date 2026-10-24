package com.ssafy.seoulisland.racing.multi;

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
 * 서울섬 도로 레이스 "같이 달리기" 방 (실제 HTTP · WebSocket · PostgreSQL):
 * 도로 코스 방 만들기 · 코스별 목록 · 아이템전 거절 / 섬 장소 race:{방} 은 그 방 참가자만 (아니면 world) → 같은 방끼리만 보임.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RoadRoomApiTest {
    @LocalServerPort int port;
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

    Who member() throws Exception {
        String uid = "r" + UUID.randomUUID().toString().replace("-", "").substring(0, 7);
        send("POST", "/api/v1/auth/signup", Map.of("loginId", "k" + uid, "password", "testpassword1", "nickname", uid), null);
        var res = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login")).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("loginId", "k" + uid, "password", "testpassword1")))).build(), HttpResponse.BodyHandlers.ofString());
        String cookie = res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION=")).map(v -> v.substring(0, v.indexOf(';'))).findFirst().orElseThrow();
        return new Who(UUID.fromString(json.readTree(res.body()).path("player").path("id").asString()), cookie);
    }

    /** 섬 접속 (회원 쿠키) · 받은 메시지 큐 */
    class Island extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        WebSocketSession session;

        Island open(String cookie) throws Exception {
            WebSocketHttpHeaders h = new WebSocketHttpHeaders();
            h.add("Cookie", cookie);
            h.add("Origin", "http://localhost:5173");
            session = new StandardWebSocketClient().execute(this, h, URI.create("ws://localhost:" + port + "/ws/island")).get(5, TimeUnit.SECONDS);
            return this;
        }

        void send(Map<String, Object> m) throws Exception { session.sendMessage(new TextMessage(json.writeValueAsString(m))); }

        JsonNode await(String type) throws Exception {
            long until = System.currentTimeMillis() + 5_000;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(100, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").stringValue())) return m;
            }
            throw new AssertionError(type + " 메시지가 오지 않았어요");
        }

        final Map<String, String> places = new java.util.concurrent.ConcurrentHashMap<>(); // 본 주민마다 마지막 장소

        /** state 에서 그 주민의 장소(pl)가 나올 때까지 (한 state 에 여러 주민이 같이 올 수 있어 본 것은 모두 기억) */
        String placeOf(String resident) throws Exception {
            long until = System.currentTimeMillis() + 5_000;
            while (!places.containsKey(resident) && System.currentTimeMillis() < until)
                for (JsonNode p : await("state").path("ps")) if (p.has("pl")) places.put(p.path("id").stringValue(), p.path("pl").stringValue());
            return places.get(resident);
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) { inbox.add(json.readTree(message.getPayload())); }
    }

    @Test
    void 도로_코스_방을_만들고_코스별로_목록이_나뉜다() throws Exception {
        Who a = member(), b = member();
        Res made = send("POST", "/api/v1/kart-rooms", Map.of("kind", "RANKED", "track", "cityhall"), a.cookie());
        assertThat(made.status()).as(made.body().toString()).isEqualTo(200);
        assertThat(made.body().path("game").asString()).isEqualTo("ROAD");
        assertThat(made.body().path("name").asString()).endsWith("의 도로 레이스");
        String id = made.body().path("id").asString();

        assertThat(send("GET", "/api/v1/kart-rooms?track=cityhall", null, b.cookie()).body().path("items").toString()).contains(id);
        assertThat(send("GET", "/api/v1/kart-rooms?track=rookie", null, b.cookie()).body().path("items").toString()).doesNotContain(id);
        assertThat(send("POST", "/api/v1/kart-rooms/" + id + "/join", Map.of(), b.cookie()).body().path("players").size()).isEqualTo(2);

        Who c = member();
        Res item = send("POST", "/api/v1/kart-rooms", Map.of("kind", "ITEM", "track", "cityhall"), c.cookie());
        assertThat(item.status()).isEqualTo(400);
        assertThat(item.body().path("code").asString()).isEqualTo("KART_ROOM_INVALID");
        assertThat(send("POST", "/api/v1/kart-rooms", Map.of("kind", "RANKED", "track", "nowhere"), c.cookie()).status()).isEqualTo(400);
        service.leave(a.id(), UUID.fromString(id));
        service.leave(b.id(), UUID.fromString(id));
    }

    @Test
    void 섬_장소_race는_그_방_참가자만_쓸_수_있다() throws Exception {
        Who a = member(), outsider = member();
        String room = send("POST", "/api/v1/kart-rooms", Map.of("kind", "FRIENDLY", "track", "riverside"), a.cookie()).body().path("id").asString();

        Island watcher = new Island().open(member().cookie());
        watcher.send(Map.of("t", "hello", "name", "보는사람"));
        watcher.await("welcome");
        Island ia = new Island().open(a.cookie());
        ia.send(Map.of("t", "hello", "name", "a"));
        String aid = ia.await("welcome").path("you").stringValue();
        Island io = new Island().open(outsider.cookie());
        io.send(Map.of("t", "hello", "name", "o"));
        String oid = io.await("welcome").path("you").stringValue();

        ia.send(Map.of("t", "move", "x", 1.0, "y", 0, "z", 1.0, "yaw", 0, "a", "idle", "pl", "race:" + room));
        io.send(Map.of("t", "move", "x", 2.0, "y", 0, "z", 2.0, "yaw", 0, "a", "idle", "pl", "race:" + room));
        assertThat(watcher.placeOf(aid)).isEqualTo("race:" + room);
        assertThat(watcher.placeOf(oid)).as("참가하지 않은 사람은 레이스 공간에 들어갈 수 없음").isEqualTo("world");
        service.leave(a.id(), UUID.fromString(room));
        for (Island i : new Island[] {watcher, ia, io}) { i.session.sendMessage(new org.springframework.web.socket.TextMessage("{\"t\":\"bye\"}")); i.session.close(); }
    }
}
