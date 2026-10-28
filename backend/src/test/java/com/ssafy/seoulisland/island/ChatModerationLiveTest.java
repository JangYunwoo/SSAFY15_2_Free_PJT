package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 실제 Laya → 실제 Spring WebSocket → 실제 PostgreSQL. 판정기나 신고 서비스 대역을 사용하지 않는다. */
@EnabledIfEnvironmentVariable(named = "LAYA_SMOKE_URL", matches = ".+")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "app.chat-moderation.enabled=true")
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class ChatModerationLiveTest {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final List<WebSocketSession> sockets = new ArrayList<>();

    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;

    @DynamicPropertySource
    static void modelServer(DynamicPropertyRegistry properties) {
        properties.add("app.chat-moderation.base-url", () -> System.getenv("LAYA_SMOKE_URL"));
    }

    @AfterEach
    void close() throws Exception {
        for (WebSocketSession socket : sockets) if (socket.isOpen()) socket.close();
    }

    @Test
    void actualChatCensorsProfanityReportsOriginalAndKeepsNormalMessages() throws Exception {
        var fx = new AdminFixtures(new ApiClient(port), jdbc);
        var author = fx.member();
        var reader = fx.member();
        var admin = fx.admin();
        var sender = new Chat(author.cookie());
        sender.await("welcome");
        var receiver = new Chat(reader.cookie());
        receiver.await("welcome");

        for (String normal : List.of("ㅇㅇ", "뭐해", "어디야", "나 왔어", "배틀 하자", "okay", "안녕하세요! 같이 게임해요", "시발역에서 기차를 타요", "보지 마", "class assignment", "hello Saturday")) {
            sender.say(normal);
            assertThat(sender.await("chat").path("text").asString()).isEqualTo(normal);
            assertThat(receiver.await("chat").path("text").asString()).isEqualTo(normal);
        }
        assertThat(reportCount(author.playerId())).isZero();

        List<String> profane = List.of("씨발 병신아 꺼져", "ㅅㅂ ㅂㅅ아", "슈발", "빙신", "ㅄ", "fuxk", "gandu", "sex");
        for (String text : profane) {
            sender.say(text);
            assertThat(sender.await("chat").path("text").asString()).isEqualTo(LayaChatModerator.CENSORED);
            assertThat(receiver.await("chat").path("text").asString()).isEqualTo(LayaChatModerator.CENSORED);
        }
        assertThat(reportCount(author.playerId())).isEqualTo(profane.size());
        List<Map<String, Object>> reports = jdbc.queryForList("""
                SELECT id, type, source, reporter_player_id, evidence::text AS evidence
                  FROM player_reports WHERE target_player_id = ? ORDER BY created_at
                """, author.playerId());
        for (int i = 0; i < reports.size(); i++) {
            Map<String, Object> report = reports.get(i);
            assertThat(report.get("source")).isEqualTo("LAYA");
            assertThat(report.get("type")).isEqualTo("ABUSE");
            assertThat(report.get("reporter_player_id")).isNull();
            JsonNode evidence = JSON.readTree((String) report.get("evidence"));
            assertThat(evidence.path("chat").get(0).path("text").asString()).isEqualTo(profane.get(i));
            assertThat(evidence.path("moderation").path("model").asString()).isEqualTo(System.getenv().getOrDefault("LAYA_MODEL", "seoulisland-chat"));
            assertThat(evidence.path("moderation").path("modelAvailable").asBoolean()).isTrue();
            assertThat(evidence.path("moderation").path("basis").asString()).isEqualTo("EXPLICIT_PROFANITY");
            assertThat(evidence.path("moderation").path("probability").asDouble()).isBetween(0.0, 1.0);
            var detail = fx.call(admin, "GET", "/api/v1/admin/player-reports/" + report.get("id"), null);
            assertThat(detail.status()).isEqualTo(200);
            assertThat(detail.body().get("reporterName")).isEqualTo("Laya 자동 신고");
            assertThat(detail.body().get("evidence").toString()).contains(profane.get(i));
        }
        var newcomer = new Chat(fx.member().cookie());
        String history = newcomer.await("welcome").path("chat").toString();
        assertThat(history).contains(LayaChatModerator.CENSORED, "안녕하세요! 같이 게임해요", "시발역에서 기차를 타요");
        assertThat(history).doesNotContain(profane.toArray(String[]::new));

        // 별도 예외 없이 정식 배틀 마이그레이션만 적용되었는지 실제 DB에서도 확인한다.
        assertThat(jdbc.queryForList("SELECT version FROM flyway_schema_history WHERE script LIKE '%__drawn_gun_battle.sql'", String.class))
                .containsExactly("20261023033345");
    }

    private int reportCount(UUID playerId) {
        return jdbc.queryForObject("SELECT count(*) FROM player_reports WHERE target_player_id = ?", Integer.class, playerId);
    }

    private final class Chat extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        final WebSocketSession socket;

        Chat(String cookie) throws Exception {
            var headers = new WebSocketHttpHeaders();
            headers.add("Cookie", cookie);
            socket = new StandardWebSocketClient().execute(this, headers, URI.create("ws://localhost:" + port + "/ws/island"))
                    .get(5, TimeUnit.SECONDS);
            sockets.add(socket);
            socket.sendMessage(new TextMessage(JSON.writeValueAsString(Map.of("t", "hello", "name", "검증주민", "look", Map.of(), "pl", "world"))));
        }

        void say(String text) throws Exception {
            Thread.sleep(550); // 실제 채팅의 500ms 전송 간격을 지킨다.
            socket.sendMessage(new TextMessage(JSON.writeValueAsString(Map.of("t", "chat", "text", text))));
        }

        JsonNode await(String type) throws Exception {
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(15);
            while (System.nanoTime() < deadline) {
                JsonNode message = inbox.poll(100, TimeUnit.MILLISECONDS);
                if (message != null && type.equals(message.path("t").asString())) return message;
            }
            throw new AssertionError("Missing real WebSocket message: " + type);
        }

        @Override
        protected void handleTextMessage(WebSocketSession session, TextMessage message) {
            inbox.add(JSON.readTree(message.getPayload()));
        }
    }
}
