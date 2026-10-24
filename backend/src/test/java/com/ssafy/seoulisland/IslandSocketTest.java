package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.ops.RealtimeMeters;

import io.micrometer.core.instrument.MeterRegistry;
import com.ssafy.seoulisland.player.PlayerService;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class IslandSocketTest {

    @LocalServerPort
    int port;

    @Autowired
    JsonMapper mapper;

    @Autowired
    PlayerService players;

    final List<Client> clients = new ArrayList<>();

    /** 받은 메시지를 큐에 모아 두는 테스트용 접속 */
    class Client extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        WebSocketSession session;
        volatile CloseStatus closed;

        Client open() throws Exception {
            return open(null);
        }

        /** cookie 가 있으면 그 로그인 세션으로 연다 (회원) */
        Client open(String cookie) throws Exception {
            WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
            if (cookie != null) {
                headers.add("Cookie", cookie);
            }
            session = new StandardWebSocketClient()
                    .execute(this, headers, URI.create("ws://localhost:" + port + "/ws/island")).get(5, TimeUnit.SECONDS);
            clients.add(this);
            return this;
        }

        void send(Map<String, Object> msg) throws Exception {
            session.sendMessage(new TextMessage(mapper.writeValueAsString(msg)));
        }

        /** 이 종류(t)의 메시지가 올 때까지 기다림 (다른 종류는 건너뜀) */
        JsonNode await(String type) throws Exception {
            long until = System.currentTimeMillis() + 5_000;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(100, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").stringValue())) {
                    return m;
                }
            }
            throw new AssertionError(type + " 메시지가 오지 않았어요");
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) {
            inbox.add(mapper.readTree(message.getPayload()));
        }

        @Override
        public void afterConnectionClosed(WebSocketSession s, CloseStatus status) {
            closed = status;
        }
    }

    @Autowired
    MeterRegistry meterRegistry;

    double serverClosed(String reason) {
        var c = meterRegistry.find(RealtimeMeters.WS_SERVER_CLOSED).tag("game", "island").tag("reason", reason).counter();
        return c == null ? 0 : c.count();
    }

    Client guest(String name) throws Exception {
        Client c = new Client().open();
        c.send(Map.of("t", "hello", "name", name, "look", Map.of("type", "cat", "shirt", "#ff8fa3"), "x", 1.5, "z", -2.0));
        return c;
    }

    @AfterEach
    void closeAll() throws Exception {
        for (Client c : clients) {
            if (c.session.isOpen()) {
                c.session.close();
            }
        }
    }

    @Test
    void 들어오면_먼저_와_있던_주민이_보이고_서로_알림을_받는다() throws Exception {
        Client a = guest("가나");
        JsonNode wa = a.await("welcome");
        Client b = guest("다라");
        JsonNode wb = b.await("welcome");

        assertThat(wb.path("players").size()).isGreaterThanOrEqualTo(1);
        JsonNode seen = null;
        for (JsonNode p : wb.path("players")) {
            if (p.path("id").stringValue().equals(wa.path("you").stringValue())) {
                seen = p;
            }
        }
        assertThat(seen).isNotNull();
        assertThat(seen.path("name").stringValue()).isEqualTo("가나");
        assertThat(seen.path("look").path("type").stringValue()).isEqualTo("cat");
        assertThat(seen.path("x").asDouble()).isEqualTo(1.5);

        JsonNode join = a.await("join");
        assertThat(join.path("p").path("name").stringValue()).isEqualTo("다라");

        b.session.close();
        JsonNode leave = a.await("leave");
        assertThat(leave.path("id").stringValue()).isEqualTo(wb.path("you").stringValue());
    }

    @Test
    void 움직이면_다른_주민에게_위치가_간다() throws Exception {
        Client a = guest("마바");
        a.await("welcome");
        Client b = guest("사아");
        String bid = b.await("welcome").path("you").stringValue();

        b.send(Map.of("t", "move", "x", 10.25, "y", 0, "z", 20.5, "yaw", 1.2, "a", "run", "pl", "world"));
        JsonNode moved = null;
        while (moved == null) {
            for (JsonNode p : a.await("state").path("ps")) {
                if (p.path("id").stringValue().equals(bid)) {
                    moved = p;
                }
            }
        }
        assertThat(moved.path("x").asDouble()).isEqualTo(10.25);
        assertThat(moved.path("z").asDouble()).isEqualTo(20.5);
        assertThat(moved.path("a").stringValue()).isEqualTo("run");
    }

    @Test
    void 채팅은_모두에게_가고_다듬어지며_새로_온_주민도_최근_채팅을_본다() throws Exception {
        // 채팅은 회원만 (손님은 신고할 수 없어 채팅도 막는다, docs/designs/admin-console.md §4)
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();
        String nickname = String.valueOf(api.send("GET", "/api/v1/me", null, cookie).child("player").get("nickname"));
        Client a = new Client().open(cookie);
        a.send(Map.of("t", "hello", "look", Map.of()));
        a.await("welcome");
        a.send(Map.of("t", "chat", "text", "  안녕\n  서울섬!  "));
        JsonNode chat = a.await("chat");
        assertThat(chat.path("text").stringValue()).isEqualTo("안녕 서울섬!");
        assertThat(chat.path("name").stringValue()).isEqualTo(nickname);

        Client b = guest("카타");
        JsonNode welcome = b.await("welcome");
        List<String> texts = new ArrayList<>();
        welcome.path("chat").forEach(c -> texts.add(c.path("text").stringValue()));
        assertThat(texts).contains("안녕 서울섬!");
    }

    @Test
    void 회원은_보낸_playerId와_이름을_무시하고_세션_이름으로_들어오며_다른_창으로_들어오면_예전_창은_나간다() throws Exception {
        // 남의 레거시 주민 번호를 보내도 그 사람 이름·모습으로 바뀌지 않는다
        long victim = players.login("피해자", Map.of("type", "bear", "shirt", "#7bc8f6")).id();
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();
        String nickname = api.send("GET", "/api/v1/me", null, cookie).child("player").get("nickname").toString();

        Client first = new Client().open(cookie);
        first.send(Map.of("t", "hello", "playerId", victim, "name", "가짜이름", "look", Map.of("type", "cat", "shirt", "#000000")));
        JsonNode w = first.await("welcome");
        assertThat(w.path("name").stringValue()).isEqualTo(nickname);

        double duplicatesBefore = serverClosed("duplicate");
        Client second = new Client().open(cookie);
        second.send(Map.of("t", "hello", "playerId", victim));
        assertThat(second.await("welcome").path("name").stringValue()).isEqualTo(nickname);
        JsonNode bye = first.await("bye");
        assertThat(bye.path("reason").stringValue()).isEqualTo("duplicate");
        // 서버가 닫은 이유가 지표에 남는다 (S0)
        assertThat(serverClosed("duplicate")).isEqualTo(duplicatesBefore + 1);
    }

    @Test
    void 손님이_남의_playerId를_보내도_그_주민으로_들어오지_못하고_그_주민을_내보내지도_못한다() throws Exception {
        long id = players.login("파하", Map.of("type", "bear", "shirt", "#7bc8f6")).id();

        Client first = new Client().open();
        first.send(Map.of("t", "hello", "playerId", id, "name", "첫손님", "look", Map.of("type", "cat")));
        assertThat(first.await("welcome").path("name").stringValue()).isEqualTo("첫손님");

        Client second = new Client().open();
        second.send(Map.of("t", "hello", "playerId", id, "name", "둘손님"));
        assertThat(second.await("welcome").path("name").stringValue()).isEqualTo("둘손님");
        Thread.sleep(300);
        assertThat(first.session.isOpen()).isTrue();
        assertThat(first.closed).isNull();
    }

    @Autowired
    Island island;

    @Test
    void 여럿이_한꺼번에_들어왔다_나가도_남은_주민에게_나감이_가고_인원이_맞는다() throws Exception {
        int before = island.joinedCount();
        Client watcher = guest("지기");
        watcher.await("welcome");
        List<Client> crowd = new ArrayList<>();
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            Client c = guest("손님" + i);
            ids.add(c.await("welcome").path("you").stringValue());
            crowd.add(c);
        }
        assertThat(island.joinedCount()).isEqualTo(before + 21);

        // 모두 한 번씩 움직이고 한꺼번에 나간다
        for (Client c : crowd) {
            c.send(Map.of("t", "move", "x", 3.0, "y", 0, "z", 4.0, "yaw", 0.5, "a", "walk", "pl", "world"));
        }
        for (Client c : crowd) {
            c.session.close();
        }

        java.util.Set<String> left = new java.util.HashSet<>();
        while (left.size() < ids.size()) {
            left.add(watcher.await("leave").path("id").stringValue());
        }
        assertThat(left).containsExactlyInAnyOrderElementsOf(ids);
        long until = System.currentTimeMillis() + 5_000;
        while (island.joinedCount() != before + 1 && System.currentTimeMillis() < until) {
            Thread.sleep(50);
        }
        assertThat(island.joinedCount()).as("끊긴 접속이 섬에 남지 않는다").isEqualTo(before + 1);
    }

    @Test
    void 서_있는_주민의_연결_유지_메시지는_다시_뿌리지_않고_내_위치는_나에게_오지_않는다() throws Exception {
        Client a = guest("차카");
        a.await("welcome");
        Client b = guest("타파");
        String bid = b.await("welcome").path("you").stringValue();
        a.await("join");

        Map<String, Object> pose = Map.of("t", "move", "x", 7.0, "y", 0, "z", 8.0, "yaw", 0.0, "a", "idle", "pl", "world");
        b.send(pose);
        JsonNode first = a.await("state");
        assertThat(first.path("ps").get(0).path("id").stringValue()).isEqualTo(bid);

        // 같은 위치를 2초마다 보내는 연결 유지 메시지: 다른 사람에게 다시 갈 이유가 없다
        a.inbox.clear();
        b.inbox.clear();
        for (int i = 0; i < 3; i++) {
            b.send(pose);
            Thread.sleep(150);
        }
        Thread.sleep(300);
        assertThat(a.inbox).as("바뀐 것이 없으면 state 를 보내지 않는다")
                .noneMatch(m -> "state".equals(m.path("t").stringValue()));
        assertThat(b.inbox).as("자기 위치를 자기에게 되돌려 보내지 않는다")
                .noneMatch(m -> "state".equals(m.path("t").stringValue()));
    }
}
