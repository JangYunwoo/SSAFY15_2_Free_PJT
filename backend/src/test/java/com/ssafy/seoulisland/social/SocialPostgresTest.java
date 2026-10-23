package com.ssafy.seoulisland.social;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

import com.ssafy.seoulisland.mail.MailService;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 실제 HTTP 쿠키와 PostgreSQL 로 폰 친구 신청 · 수락 · 1:1 메시지를 확인한다. */
@Tag("postgres")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test", "local"})
@org.springframework.test.context.ContextConfiguration(initializers = com.ssafy.seoulisland.support.PostgresInitializer.class)
class SocialPostgresTest {
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    @Autowired MailService mail;
    static final String PASSWORD = "TestPassword123!";

    class User {
        final HttpClient http = HttpClient.newBuilder().cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL)).build();
        final String login = "s" + UUID.randomUUID().toString().replace("-", "").substring(0, 18);
        final String name = login.substring(0, 8);
        String token;
        UUID player;

        User() throws Exception {
            csrf();
            call("POST", "/auth/signup", Map.of("loginId", login, "password", PASSWORD, "nickname", name), 201);
            csrf();
            player = UUID.fromString(call("POST", "/auth/login", Map.of("loginId", login, "password", PASSWORD), 200).path("player").path("id").asText());
            csrf();
        }
        void csrf() throws Exception { token = call("GET", "/auth/csrf", null, 200).path("token").asText(); }
        JsonNode call(String method, String path, Object body, int expected) throws Exception {
            var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1" + path)).timeout(java.time.Duration.ofSeconds(10));
            if (token != null) b.header("X-CSRF-TOKEN", token);
            if (body != null) b.header("Content-Type", "application/json");
            var pub = body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body));
            var res = http.send(b.method(method, pub).build(), HttpResponse.BodyHandlers.ofString());
            assertThat(res.statusCode()).as("%s %s: %s", method, path, res.body()).isEqualTo(expected);
            return res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body());
        }
        JsonNode friends() throws Exception { return call("GET", "/me/friends", null, 200); }
        JsonNode ask(User other, int expected) throws Exception { return call("POST", "/me/friends/requests", Map.of("nickname", other.name), expected); }
        JsonNode say(User other, String text, int expected) throws Exception { return call("POST", "/me/messages/" + other.player, Map.of("text", text), expected); }
        JsonNode chat(User other) throws Exception { return call("GET", "/me/messages/" + other.player, null, 200); }
    }

    @Test void request_accept_and_remove() throws Exception {
        User a = new User(), b = new User();
        assertThat(a.ask(b, 201).path("status").asText()).isEqualTo("PENDING");
        assertThat(a.ask(b, 409).path("code").asText()).isEqualTo("ALREADY_REQUESTED");
        assertThat(a.friends().path("outgoing").get(0).path("nickname").asText()).isEqualTo(b.name);
        assertThat(b.friends().path("incoming").get(0).path("playerId").asText()).isEqualTo(a.player.toString());
        // 친구가 되기 전에는 메시지를 못 보냄
        assertThat(a.say(b, "안녕", 403).path("code").asText()).isEqualTo("NOT_FRIENDS");

        assertThat(b.call("POST", "/me/friends/" + a.player + "/accept", null, 200).path("status").asText()).isEqualTo("ACCEPTED");
        b.call("POST", "/me/friends/" + a.player + "/accept", null, 404);
        assertThat(a.ask(b, 409).path("code").asText()).isEqualTo("ALREADY_FRIENDS");
        assertThat(a.friends().path("friends").get(0).path("nickname").asText()).isEqualTo(b.name);
        assertThat(a.friends().path("outgoing").size()).isZero();

        a.call("DELETE", "/me/friends/" + b.player, null, 204);
        a.call("DELETE", "/me/friends/" + b.player, null, 204); // 없어도 성공
        assertThat(b.friends().path("friends").size()).isZero();
        assertThat(a.ask(b, 201).path("status").asText()).isEqualTo("PENDING"); // 끊은 뒤 다시 신청 가능
    }

    @Test void crossed_requests_become_friends_and_bad_targets_are_refused() throws Exception {
        User a = new User(), b = new User();
        a.ask(b, 201);
        assertThat(b.ask(a, 201).path("status").asText()).isEqualTo("ACCEPTED");
        assertThat(a.friends().path("friends").size()).isEqualTo(1);
        assertThat(db.sql("SELECT count(*) FROM friendships WHERE requester_id IN (?, ?)").params(a.player, b.player).query(Integer.class).single()).isEqualTo(1);

        assertThat(a.call("POST", "/me/friends/requests", Map.of("nickname", a.name), 422).path("code").asText()).isEqualTo("SELF_FRIEND");
        assertThat(a.call("POST", "/me/friends/requests", Map.of("nickname", "없는주민" + UUID.randomUUID().toString().substring(0, 4)), 404).path("code").asText()).isEqualTo("PLAYER_NOT_FOUND");
        a.call("POST", "/me/friends/requests", Map.of("nickname", b.name, "playerId", a.player.toString()), 400); // 행위자는 세션에서만
    }

    @Test void friend_requests_and_accepts_land_in_mail_and_mail_can_be_read() throws Exception {
        User a = new User(), b = new User(), c = new User();
        a.ask(b, 201);
        JsonNode inbox = b.call("GET", "/me/mail", null, 200);
        assertThat(inbox.path("unread").asInt()).isEqualTo(1);
        JsonNode first = inbox.path("items").get(0);
        assertThat(first.path("kind").asText()).isEqualTo("FRIEND_REQUEST");
        assertThat(first.path("data").path("nickname").asText()).isEqualTo(a.name);
        assertThat(first.path("read").asBoolean()).isFalse();

        b.call("POST", "/me/friends/" + a.player + "/accept", null, 200);
        assertThat(a.call("GET", "/me/mail", null, 200).path("items").get(0).path("kind").asText()).isEqualTo("FRIEND_ACCEPTED");
        assertThat(a.call("GET", "/me/mail/unread", null, 200).path("unread").asInt()).isEqualTo(1);

        // 남의 메일은 읽음 처리 못 함 (있는지도 모름)
        long id = first.path("id").asLong();
        assertThat(c.call("POST", "/me/mail/" + id + "/read", null, 404).path("code").asText()).isEqualTo("MAIL_NOT_FOUND");
        assertThat(b.call("POST", "/me/mail/" + id + "/read", null, 200).path("unread").asInt()).isZero();
        assertThat(b.call("GET", "/me/mail", null, 200).path("items").get(0).path("read").asBoolean()).isTrue();
        assertThat(a.call("POST", "/me/mail/read-all", null, 200).path("unread").asInt()).isZero();
        assertThat(a.call("GET", "/me/mail/unread", null, 200).path("unread").asInt()).isZero();
        assertThat(c.call("GET", "/me/mail", null, 200).path("items").size()).isZero();
    }

    @Test void request_cancel_loop_mails_only_once() throws Exception {
        User a = new User(), b = new User();
        for (int i = 0; i < 5; i++) {
            a.ask(b, 201);
            a.call("DELETE", "/me/friends/" + b.player, null, 204);
        }
        a.ask(b, 201);
        assertThat(db.sql("SELECT count(*) FROM player_mail WHERE player_id = ? AND kind = 'FRIEND_REQUEST'")
                .param(b.player).query(Integer.class).single()).isEqualTo(1);
        // 실시간 · 받은 신청 목록은 그대로
        assertThat(b.friends().path("incoming").get(0).path("playerId").asText()).isEqualTo(a.player.toString());
    }

    @Test void addressee_friend_limit_is_enforced_on_request() throws Exception {
        User a = new User(), b = new User();
        // b 에게 이미 신청이 한도만큼 쌓여 있음
        for (int i = 0; i < SocialService.MAX_FRIENDS; i++) {
            UUID account = UUID.randomUUID(), p = UUID.randomUUID();
            db.sql("INSERT INTO accounts (id, role, status) VALUES (?, 'USER', 'ACTIVE')").param(account).update();
            db.sql("INSERT INTO players (id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)")
                    .params(p, account, "f" + p.toString().substring(0, 8)).update();
            db.sql("INSERT INTO friendships (requester_id, addressee_id) VALUES (?, ?)").params(p, b.player).update();
        }
        assertThat(a.ask(b, 422).path("code").asText()).isEqualTo("FRIEND_LIMIT_OTHER");
        assertThat(b.ask(a, 422).path("code").asText()).isEqualTo("FRIEND_LIMIT");
    }

    @Test void the_same_dedupe_key_mails_only_once() {
        UUID p = db.sql("SELECT id FROM players LIMIT 1").query(UUID.class).single();
        assertThat(mail.send(p, MailService.Kind.LOTTERY_RESULT, "t", "b", Map.of(), "test-once:" + UUID.randomUUID())).isTrue();
        String key = "test-twice:" + UUID.randomUUID();
        assertThat(mail.send(p, MailService.Kind.LOTTERY_RESULT, "t", "b", Map.of(), key)).isTrue();
        assertThat(mail.send(p, MailService.Kind.LOTTERY_RESULT, "t", "b", Map.of(), key)).isFalse();
        assertThat(db.sql("SELECT count(*) FROM player_mail WHERE dedupe_key=?").param(key).query(Integer.class).single()).isEqualTo(1);
    }

    @Test void messages_are_stored_paged_and_marked_read() throws Exception {
        User a = new User(), b = new User(), stranger = new User();
        a.ask(b, 201);
        b.call("POST", "/me/friends/" + a.player + "/accept", null, 200);

        JsonNode sent = a.say(b, "  떡볶이 먹으러 갈래?  ", 201);
        assertThat(sent.path("mine").asBoolean()).isTrue();
        assertThat(sent.path("text").asText()).isEqualTo("떡볶이 먹으러 갈래?");
        assertThat(a.say(b, "   ", 400).path("code").asText()).isEqualTo("INVALID_REQUEST");
        assertThat(a.say(b, "가".repeat(201), 400).path("code").asText()).isEqualTo("MESSAGE_TOO_LONG");

        JsonNode bf = b.friends().path("friends").get(0);
        assertThat(bf.path("unread").asInt()).isEqualTo(1);
        assertThat(bf.path("last").path("text").asText()).isEqualTo("떡볶이 먹으러 갈래?");
        assertThat(bf.path("last").path("mine").asBoolean()).isFalse();

        JsonNode chat = b.chat(a);
        assertThat(chat.path("items").get(0).path("mine").asBoolean()).isFalse();
        assertThat(b.friends().path("friends").get(0).path("unread").asInt()).isZero(); // 열어 보면 읽음
        assertThat(a.friends().path("friends").get(0).path("unread").asInt()).isZero(); // 보낸 쪽은 안 읽은 게 없음

        // 30개씩 · 오래된 → 최근 순 · before 로 앞의 것
        for (int i = 0; i < 35; i++) {
            db.sql("INSERT INTO direct_messages (sender_id, recipient_id, body) VALUES (?, ?, ?)").params(b.player, a.player, "m" + i).update();
        }
        JsonNode page = a.chat(b);
        assertThat(page.path("items").size()).isEqualTo(30);
        assertThat(page.path("more").asBoolean()).isTrue();
        assertThat(page.path("items").get(29).path("text").asText()).isEqualTo("m34");
        long first = page.path("items").get(0).path("id").asLong();
        JsonNode older = a.call("GET", "/me/messages/" + b.player + "?before=" + first, null, 200);
        assertThat(older.path("items").size()).isEqualTo(6);
        assertThat(older.path("more").asBoolean()).isFalse();
        assertThat(older.path("items").get(0).path("text").asText()).isEqualTo("떡볶이 먹으러 갈래?");

        // 친구가 아닌 사람은 대화를 못 보고 못 보냄
        stranger.call("GET", "/me/messages/" + a.player, null, 403);
        stranger.say(a, "누구게", 403);
    }
}
