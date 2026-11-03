package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.net.URI;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 이름표 칭호가 바뀌면 섬의 모두에게 { t:titles, list } — 내 화면만 바뀌고 남의 화면은 옛 칭호이던 문제. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class TitleSyncSocketTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    Island island;

    private final List<WebSocketSession> sockets = new ArrayList<>();

    @AfterEach
    void cleanup() throws Exception {
        for (WebSocketSession s : sockets) {
            if (s.isOpen()) {
                s.sendMessage(new TextMessage("{\"t\":\"bye\"}"));
                s.close();
            }
        }
    }

    @Test
    @DisplayName("관리자가 칭호를 주고 · 거두면 다른 주민에게 titles(racing) 이 가고, 실패한 요청은 알리지 않는다")
    void 관리자_칭호_알림() throws Exception {
        Who admin = fx().admin();
        Who target = fx().member();
        Listener other = new Listener().open(fx().member().cookie());
        other.await("welcome");
        String path = "/api/v1/admin/players/" + target.playerId() + "/title";

        Res bad = fx().call(admin, "PUT", path, Map.of("title", "", "color", "#8b5cf6", "reason", "빈 칭호"));
        assertThat(bad.status()).isEqualTo(400);
        assertThat(other.next("titles", 600)).isNull();

        Res set = fx().call(admin, "PUT", path, Map.of("title", "동글서울 개척자", "color", "#8b5cf6", "reason", "이벤트 우승"));
        assertThat(set.status()).isEqualTo(200);
        assertThat(other.next("titles", 5_000).path("list").asString()).isEqualTo("racing");

        Res removed = fx().call(admin, "DELETE", path, Map.of("reason", "이벤트 끝"));
        assertThat(removed.status()).isEqualTo(200);
        assertThat(other.next("titles", 5_000).path("list").asString()).isEqualTo("racing");
    }

    @Test
    @DisplayName("대표 칭호를 내리면 다른 주민에게 titles(racing) 이 간다")
    void 대표_칭호_알림() throws Exception {
        Who me = fx().member();
        Listener other = new Listener().open(fx().member().cookie());
        other.await("welcome");
        Map<String, Object> body = new HashMap<>();
        body.put("code", null);
        Res res = fx().call(me, "PUT", "/api/v1/me/titles/representative", body);
        assertThat(res.status()).as(String.valueOf(res.body())).isEqualTo(200);
        assertThat(other.next("titles", 5_000).path("list").asString()).isEqualTo("racing");
    }

    @Test
    @DisplayName("트랜잭션 밖에서는 바로 보낸다 (학습 칭호 development)")
    void 트랜잭션_밖() throws Exception {
        Listener other = new Listener().open(fx().member().cookie());
        other.await("welcome");
        island.titlesChanged("development");
        assertThat(other.next("titles", 5_000).path("list").asString()).isEqualTo("development");
    }

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    private final class Listener extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();

        Listener open(String cookie) throws Exception {
            WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
            headers.add("Cookie", cookie);
            WebSocketSession session = new StandardWebSocketClient().execute(this, headers, URI.create("ws://localhost:" + port + "/ws/island"))
                    .get(5, TimeUnit.SECONDS);
            sockets.add(session);
            session.sendMessage(new TextMessage(JSON.writeValueAsString(Map.of("t", "hello", "name", "주민", "look", Map.of(), "pl", "world"))));
            return this;
        }

        JsonNode await(String type) throws Exception {
            JsonNode m = next(type, 8_000);
            if (m == null) {
                throw new AssertionError(type + " 메시지가 오지 않았어요");
            }
            return m;
        }

        /** type 메시지를 ms 안에 기다림 (없으면 null) */
        JsonNode next(String type, long ms) throws Exception {
            long until = System.currentTimeMillis() + ms;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(50, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").asString())) {
                    return m;
                }
            }
            return null;
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) {
            inbox.add(JSON.readTree(message.getPayload()));
        }
    }
}
