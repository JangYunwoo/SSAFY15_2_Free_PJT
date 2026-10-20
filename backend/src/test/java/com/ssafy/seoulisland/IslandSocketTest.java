package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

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

import com.ssafy.seoulisland.support.PostgresInitializer;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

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
            session = new StandardWebSocketClient().execute(this, "ws://localhost:" + port + "/ws/island").get(5, TimeUnit.SECONDS);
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
        Client a = guest("자차");
        a.await("welcome");
        a.send(Map.of("t", "chat", "text", "  안녕\n  서울섬!  "));
        JsonNode chat = a.await("chat");
        assertThat(chat.path("text").stringValue()).isEqualTo("안녕 서울섬!");
        assertThat(chat.path("name").stringValue()).isEqualTo("자차");

        Client b = guest("카타");
        JsonNode welcome = b.await("welcome");
        List<String> texts = new ArrayList<>();
        welcome.path("chat").forEach(c -> texts.add(c.path("text").stringValue()));
        assertThat(texts).contains("안녕 서울섬!");
    }

    @Test
    void 저장된_주민은_DB의_이름과_모습을_쓰고_다른_창으로_들어오면_예전_창은_나간다() throws Exception {
        long id = players.login("파하", Map.of("type", "bear", "shirt", "#7bc8f6")).id();

        Client first = new Client().open();
        first.send(Map.of("t", "hello", "playerId", id, "name", "가짜이름", "look", Map.of("type", "cat", "shirt", "#000000")));
        JsonNode w = first.await("welcome");
        assertThat(w.path("name").stringValue()).isEqualTo("파하");

        Client watcher = guest("구경꾼");
        JsonNode me = null;
        for (JsonNode p : watcher.await("welcome").path("players")) {
            if (p.path("name").stringValue().equals("파하")) {
                me = p;
            }
        }
        assertThat(me).isNotNull();
        assertThat(me.path("look").path("type").stringValue()).isEqualTo("bear");

        Client second = new Client().open();
        second.send(Map.of("t", "hello", "playerId", id));
        second.await("welcome");
        JsonNode bye = first.await("bye");
        assertThat(bye.path("reason").stringValue()).isEqualTo("duplicate");
    }
}
