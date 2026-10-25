package com.ssafy.seoulisland.voice;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 보이스 토큰 API 를 실제 서블릿 · 보안 필터 · 세션으로 확인하고,
 * 섬 WebSocket profile 의 {@code vk} 가 토큰 identity 와 같은 안정 id 인지 본다 (G1 · G3 identity mapping).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.voice.enabled=true",
        "app.voice.url=wss://voice.test",
        "app.voice.api-key=test-key",
        "app.voice.api-secret=" + VoiceApiTest.SECRET,
        "app.voice.room-name=island-api-test"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class VoiceApiTest {

    static final String SECRET = "api-test-livekit-secret-0123456789";
    static final JsonMapper JSON = JsonMapper.builder().build();

    @LocalServerPort
    int port;

    final List<WebSocketSession> sockets = new ArrayList<>();

    @AfterEach
    void close() throws Exception {
        for (WebSocketSession s : sockets) {
            if (s.isOpen()) {
                s.sendMessage(new TextMessage("{\"t\":\"bye\"}")); // 직접 나감: 퇴장 유예 없이
                s.close();
            }
        }
    }

    static JsonNode claims(Res res) {
        String jwt = (String) res.body().get("participantToken");
        return JSON.readTree(new String(Base64.getUrlDecoder().decode(jwt.split("\\.")[1]), StandardCharsets.UTF_8));
    }

    @Test
    @DisplayName("손님은 401 AUTH_REQUIRED 로 토큰을 받지 못한다")
    void 손님_거부() {
        Res res = new ApiClient(port).send("POST", "/api/v1/me/voice/token", Map.of(), null);
        assertThat(res.status()).isEqualTo(401);
        assertThat(res.code()).isEqualTo("AUTH_REQUIRED");
    }

    @Test
    @DisplayName("회원은 201 을 받고, 본문으로 identity·방·권한을 바꾸려 해도 서버 값만 쓴다")
    void 회원_발급_조작_무시() {
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();
        String playerId = (String) api.send("GET", "/api/v1/me", null, cookie).child("player").get("id");

        Res res = api.send("POST", "/api/v1/me/voice/token", Map.of(
                "identity", "player:00000000-0000-0000-0000-000000000000", "name", "운영자",
                "room", "admin-room", "roomName", "admin-room",
                "grants", Map.of("roomAdmin", true, "canPublishSources", List.of("camera", "screen_share"))), cookie);

        assertThat(res.status()).isEqualTo(201);
        assertThat(res.body()).containsOnlyKeys("serverUrl", "participantToken", "expiresAt");
        assertThat(res.body().get("serverUrl")).isEqualTo("wss://voice.test");
        assertThat(res.body().toString()).doesNotContain(SECRET).doesNotContain("test-key\"");
        JsonNode c = claims(res);
        assertThat(c.path("sub").stringValue()).isEqualTo("player:" + playerId);
        assertThat(c.path("name").stringValue()).isNotEqualTo("운영자");
        assertThat(c.path("video").path("room").stringValue()).isEqualTo("island-api-test");
        assertThat(c.path("video").path("roomAdmin").asBoolean(false)).isFalse();
        assertThat(c.path("video").path("canPublishSources").toString()).isEqualTo("[\"microphone\"]");
    }

    /** 받은 메시지를 모아 두는 섬 접속 */
    final class Island extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        volatile CloseStatus closed;
        WebSocketSession session;

        Island open(String cookie) throws Exception {
            WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
            if (cookie != null) {
                headers.add("Cookie", cookie);
            }
            session = new StandardWebSocketClient()
                    .execute(this, headers, URI.create("ws://localhost:" + port + "/ws/island")).get(5, TimeUnit.SECONDS);
            sockets.add(session);
            session.sendMessage(new TextMessage(JSON.writeValueAsString(Map.of(
                    "t", "hello", "name", "같은이름", "look", Map.of("type", "cat"), "x", 0, "z", 0, "pl", "world"))));
            return this;
        }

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
            inbox.add(JSON.readTree(message.getPayload()));
        }

        @Override
        public void afterConnectionClosed(WebSocketSession s, CloseStatus status) {
            closed = status;
        }
    }

    @Test
    @DisplayName("섬 profile 의 vk 는 회원의 토큰 identity 와 같고, 다른 창으로 다시 들어와도 그대로다 (공개 번호도 고정). 손님은 null")
    void 안정_identity_매핑() throws Exception {
        ApiClient api = new ApiClient(port);
        String cookie = api.newSession();
        String identity = claims(api.send("POST", "/api/v1/me/voice/token", null, cookie)).path("sub").stringValue();

        Island watcher = new Island().open(null);
        watcher.await("welcome");

        Island first = new Island().open(cookie);
        String firstId = first.await("welcome").path("you").stringValue();
        JsonNode join1 = watcher.await("join").path("p");
        assertThat(join1.path("id").stringValue()).isEqualTo(firstId);
        assertThat(join1.path("vk").stringValue()).isEqualTo(identity);

        // 같은 회원이 다른 창으로 다시 들어옴 → 예전 창은 나가고, 같은 번호 · 같은 vk 로 다시 입장
        Island second = new Island().open(cookie);
        String secondId = second.await("welcome").path("you").stringValue();
        assertThat(secondId).as("공개 번호는 회원마다 고정 (S1)").isEqualTo(firstId);
        assertThat(watcher.await("leave").path("id").stringValue()).isEqualTo(firstId);
        JsonNode join2 = watcher.await("join").path("p");
        assertThat(join2.path("id").stringValue()).isEqualTo(secondId);
        assertThat(join2.path("vk").stringValue()).isEqualTo(identity);

        // 손님(이름이 같아도)은 vk 가 없다
        Island guest = new Island().open(null);
        guest.await("welcome");
        JsonNode join3 = watcher.await("join").path("p");
        assertThat(join3.path("name").stringValue()).isEqualTo("같은이름");
        assertThat(join3.path("vk").isNull()).isTrue();
    }
}
