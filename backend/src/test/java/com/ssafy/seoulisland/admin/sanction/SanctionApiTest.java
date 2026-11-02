package com.ssafy.seoulisland.admin.sanction;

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
import java.util.UUID;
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

/** 제재: 경고 · 채팅 금지 · 이용 정지 발급과 해제, 그리고 집행(채팅 · 섬 접속 · 세션 · 로그인 · 요청). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class SanctionApiTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String PASSWORD = "testpassword1";

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    SanctionCache cache;

    private final List<WebSocketSession> sockets = new ArrayList<>();

    @AfterEach
    void cleanup() throws Exception {
        for (WebSocketSession s : sockets) {
            if (s.isOpen()) {
                s.sendMessage(new TextMessage("{\"t\":\"bye\"}")); // 직접 나감: 퇴장 유예 없이
                s.close();
            }
        }
    }

    private ApiClient api() {
        return new ApiClient(port);
    }

    private AdminFixtures fx() {
        return new AdminFixtures(api(), jdbc);
    }

    private final class Listener extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        WebSocketSession session;

        Listener open(String cookie) throws Exception {
            WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
            if (cookie != null) {
                headers.add("Cookie", cookie);
            }
            session = new StandardWebSocketClient().execute(this, headers, URI.create("ws://localhost:" + port + "/ws/island"))
                    .get(5, TimeUnit.SECONDS);
            sockets.add(session);
            session.sendMessage(new TextMessage(JSON.writeValueAsString(Map.of("t", "hello", "name", "손님", "look", Map.of(), "pl", "world"))));
            return this;
        }

        void chat(String text) throws Exception {
            session.sendMessage(new TextMessage(JSON.writeValueAsString(Map.of("t", "chat", "text", text))));
        }

        JsonNode await(String type) throws Exception {
            long until = System.currentTimeMillis() + 8_000;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(100, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").asString())) {
                    return m;
                }
            }
            throw new AssertionError(type + " 메시지가 오지 않았어요");
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) {
            inbox.add(JSON.readTree(message.getPayload()));
        }
    }

    private Res sanction(Who admin, Who target, String type, Long minutes) {
        Map<String, Object> body = new HashMap<>();
        body.put("type", type);
        body.put("durationMinutes", minutes);
        body.put("reason", "테스트 " + type);
        body.put("publicReason", "욕설");
        return fx().call(admin, "POST", "/api/v1/admin/players/" + target.playerId() + "/sanctions", body);
    }

    private Res revoke(Who admin, Object sanctionId) {
        return fx().call(admin, "POST", "/api/v1/admin/sanctions/" + sanctionId + "/revoke", Map.of("reason", "해제 테스트"));
    }

    private Res login(Who who) {
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", who.loginId(), "password", PASSWORD), null);
    }

    @Test
    @DisplayName("채팅 금지: 말하면 막히고 다른 사람에게 가지 않는다, 겹친 금지는 하나를 풀어도 남는다")
    void 채팅_금지() throws Exception {
        Who admin = fx().admin();
        Who member = fx().member();
        Listener speaker = new Listener().open(member.cookie());
        speaker.await("welcome");

        // 짧은 금지 위에 더 긴 금지 (연장 발급). 반대 순서는 409 SANCTION_ALREADY_ACTIVE (9번 2-c)
        Res shortMute = sanction(admin, member, "CHAT_MUTE", 10L);
        assertThat(shortMute.status()).isEqualTo(200);
        Res longMute = sanction(admin, member, "CHAT_MUTE", 60L);
        assertThat(longMute.status()).isEqualTo(200);
        assertThat(sanction(admin, member, "CHAT_MUTE", 30L).code()).isEqualTo("SANCTION_ALREADY_ACTIVE");
        speaker.chat("안녕");
        assertThat(speaker.await("muted").path("message").asString()).contains("채팅이 제한");

        // 긴 금지를 풀어도 짧은 금지가 남아 있다
        revoke(admin, longMute.body().get("id"));
        Thread.sleep(1_100); // 채팅 간격
        speaker.chat("아직?");
        speaker.await("muted");

        revoke(admin, shortMute.body().get("id"));
        Thread.sleep(1_100);
        speaker.chat("풀렸다");
        assertThat(speaker.await("chat").path("text").asString()).isEqualTo("풀렸다");
    }

    @Test
    @DisplayName("손님은 채팅할 수 없다")
    void 손님_채팅() throws Exception {
        Listener guest = new Listener().open(null);
        guest.await("welcome");
        guest.chat("안녕하세요");
        assertThat(guest.await("muted").path("message").asString()).contains("로그인");
    }

    @Test
    @DisplayName("이용 정지: 섬에서 바로 끊기고, 기존 세션이 지워지고, 다시 로그인도 막힌다. 해제하면 들어온다")
    void 이용_정지() throws Exception {
        Who admin = fx().admin();
        Who member = fx().member();
        Listener island = new Listener().open(member.cookie());
        island.await("welcome");

        Res ban = sanction(admin, member, "GAME_BAN", 24 * 60L);
        assertThat(ban.status()).isEqualTo(200);
        JsonNode bye = island.await("bye");
        assertThat(bye.path("reason").asString()).isEqualTo("banned");
        assertThat(bye.path("message").asString()).contains("이용이 제한").contains("욕설");

        // 예전 세션은 지워졌다 (401) · 다시 로그인하면 정지 안내
        assertThat(api().send("GET", "/api/v1/me/mail", null, member.cookie()).status()).isIn(401, 403);
        Res relogin = login(member);
        assertThat(relogin.status()).isEqualTo(403);
        assertThat(relogin.code()).isEqualTo("ACCOUNT_BANNED");
        assertThat(relogin.details()).containsKey("endsAt");

        assertThat(revoke(admin, ban.body().get("id")).status()).isEqualTo(200);
        assertThat(login(member).status()).isEqualTo(200);
        assertThat(jdbc.queryForList("SELECT action FROM admin_actions WHERE admin_player_id = ? ORDER BY created_at",
                String.class, admin.playerId())).containsExactly("SANCTION_ISSUE", "SANCTION_REVOKE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id = ? AND kind = 'ADMIN_NOTICE'",
                Long.class, member.playerId())).isEqualTo(2);
    }

    @Test
    @DisplayName("정지 뒤 남은 세션(로그인과 정지가 겹친 경우)도 다음 요청에서 막힌다")
    void 남은_세션() {
        Who member = fx().member();
        Who admin = fx().admin();
        assertThat(api().send("GET", "/api/v1/me/mail", null, member.cookie()).status()).isEqualTo(200);
        // 세션 삭제를 거치지 않고 제재만 생긴 상황
        jdbc.update("""
                INSERT INTO sanctions (player_id, type, ends_at, reason, issued_by) VALUES (?, 'GAME_BAN', now() + interval '1 hour', '경쟁', ?)
                """, member.playerId(), admin.playerId());
        cache.recompute(member.playerId());
        Res blocked = api().send("GET", "/api/v1/me/mail", null, member.cookie());
        assertThat(blocked.status()).isEqualTo(403);
        assertThat(blocked.code()).isEqualTo("ACCOUNT_BANNED");
        // 세션도 끝났다
        jdbc.update("UPDATE sanctions SET revoked_at = now(), revoked_by = ? WHERE player_id = ?", admin.playerId(), member.playerId());
        cache.recompute(member.playerId());
        assertThat(api().send("GET", "/api/v1/me/mail", null, member.cookie()).status()).isEqualTo(401);
    }

    @Test
    @DisplayName("기간이 지난 정지는 저절로 풀린다")
    void 만료() {
        Who member = fx().member();
        Who admin = fx().admin();
        jdbc.update("""
                INSERT INTO sanctions (player_id, type, starts_at, ends_at, reason, issued_by)
                VALUES (?, 'GAME_BAN', now() - interval '2 hours', now() - interval '1 hour', '지난 정지', ?)
                """, member.playerId(), admin.playerId());
        cache.reloadAll();
        assertThat(login(member).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("경고는 메일만, 입력 검증 · 자기 자신 제재 거절")
    void 경고와_검증() {
        Who admin = fx().admin();
        Who member = fx().member();
        Res warn = sanction(admin, member, "WARNING", 999L);
        assertThat(warn.status()).isEqualTo(200);
        assertThat(warn.body().get("endsAt")).isNull();
        assertThat(warn.body().get("active")).isEqualTo(false);
        assertThat(jdbc.queryForObject("SELECT title FROM player_mail WHERE player_id = ? ORDER BY id DESC LIMIT 1", String.class,
                member.playerId())).isEqualTo("운영 정책 경고");
        assertThat(login(member).status()).isEqualTo(200);

        assertThat(sanction(admin, member, "BANANA", 10L).status()).isEqualTo(400);
        assertThat(sanction(admin, member, "CHAT_MUTE", 0L).status()).isEqualTo(400);
        assertThat(sanction(admin, admin, "GAME_BAN", 10L).code()).isEqualTo("SELF_SANCTION");
        Res history = api().send("GET", "/api/v1/admin/players/" + member.playerId() + "/sanctions", null, admin.cookie());
        assertThat(history.list("sanctions")).hasSize(1);
        assertThat(revoke(admin, UUID.randomUUID()).status()).isEqualTo(404);
    }
}
