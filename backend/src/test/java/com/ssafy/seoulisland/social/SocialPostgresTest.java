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

    @Test void friends_carry_their_look_for_the_profile_face() throws Exception {
        User a = new User(), b = new User();
        a.ask(b, 201);
        b.ask(a, 201);
        assertThat(a.friends().path("friends").get(0).path("look").isNull()).isTrue(); // 캐릭터를 아직 안 만듦
        db.sql("INSERT INTO player_customization(player_id, base_look) VALUES (?, CAST(? AS jsonb)) ON CONFLICT (player_id) DO UPDATE SET base_look = EXCLUDED.base_look")
                .params(b.player, "{\"type\":\"human\",\"hairStyle\":\"bob\",\"skin\":\"#f2c9a0\"}").update();
        JsonNode look = a.friends().path("friends").get(0).path("look");
        assertThat(look.path("hairStyle").asText()).isEqualTo("bob");
        assertThat(look.path("skin").asText()).isEqualTo("#f2c9a0");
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

    // --- 🌸 꽃 주기 · 베스트프렌드 ---------------------------------------------

    void bouquets(User u, int n) {
        UUID def = db.sql("SELECT id FROM item_definitions WHERE code = 'FLOWER_BOUQUET'").query(UUID.class).single();
        db.sql("""
            INSERT INTO inventory_stacks (player_id, item_definition_id, quantity) VALUES (?, ?, ?)
            ON CONFLICT (player_id, item_definition_id) DO UPDATE SET quantity = inventory_stacks.quantity + EXCLUDED.quantity
            """).params(u.player, def, n).update();
    }
    int bouquetsOf(User u) {
        return db.sql("""
            SELECT coalesce(sum(s.quantity), 0) FROM inventory_stacks s JOIN item_definitions d ON d.id = s.item_definition_id
            WHERE s.player_id = ? AND d.code = 'FLOWER_BOUQUET'""").param(u.player).query(Integer.class).single();
    }
    JsonNode flower(User from, User to, String key, int expected) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/me/friends/" + to.player + "/flowers"))
                .timeout(java.time.Duration.ofSeconds(10)).header("X-CSRF-TOKEN", from.token).header("Idempotency-Key", key);
        var res = from.http.send(b.POST(HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.ofString());
        assertThat(res.statusCode()).as("flower: %s", res.body()).isEqualTo(expected);
        return json.readTree(res.body());
    }
    /** 테스트용 "날짜 넘기기": 이 둘의 마지막 점수 날짜를 하루 전으로 */
    void yesterday(User a, User b) {
        db.sql("""
            UPDATE friendships SET bond_day = bond_day - 1
            WHERE LEAST(requester_id, addressee_id) = LEAST(:a, :b) AND GREATEST(requester_id, addressee_id) = GREATEST(:a, :b)
            """).param("a", a.player).param("b", b.player).update();
        // 꽃 기록도 하루 전으로 (친구 한 명에게 하루 한 번 규칙)
        db.sql("UPDATE flower_gifts SET created_at = created_at - INTERVAL '1 day' WHERE sender_id IN (:a, :b) AND recipient_id IN (:a, :b)")
                .param("a", a.player).param("b", b.player).update();
    }
    JsonNode friendOf(User u, User other) throws Exception {
        for (JsonNode f : u.friends().path("friends")) if (f.path("playerId").asText().equals(other.player.toString())) return f;
        return null;
    }

    @Test void flowers_go_only_to_friends_score_once_a_day_and_make_best_friends_at_seven() throws Exception {
        User a = new User(), b = new User(), stranger = new User();
        bouquets(a, 20); bouquets(b, 5); bouquets(stranger, 1);
        // 친구가 아니면 못 줌 (꽃다발도 그대로)
        assertThat(flower(stranger, a, "s-1", 403).path("code").asText()).isEqualTo("NOT_FRIENDS");
        assertThat(bouquetsOf(stranger)).isEqualTo(1);
        a.ask(b, 201);
        assertThat(flower(a, b, "pending", 403).path("code").asText()).isEqualTo("NOT_FRIENDS"); // 신청 중일 때도
        b.call("POST", "/me/friends/" + a.player + "/accept", null, 200);

        JsonNode first = flower(a, b, "a-1", 200);
        assertThat(first.path("bond").path("points").asInt()).isEqualTo(1);
        assertThat(first.path("bond").path("gained").asBoolean()).isTrue();
        assertThat(bouquetsOf(a)).isEqualTo(19);
        assertThat(bouquetsOf(b)).isEqualTo(6);
        // 같은 키로 다시 와도 한 번만
        flower(a, b, "a-1", 200);
        assertThat(bouquetsOf(a)).isEqualTo(19);
        // 같은 친구에게는 하루 한 번: 새 키로 다시 주면 409 · 꽃다발은 그대로 · 친구 목록에서 💐 버튼을 끄는 값
        assertThat(flower(a, b, "a-2", 409).path("code").asText()).isEqualTo("ALREADY_GIVEN_TODAY");
        assertThat(bouquetsOf(a)).isEqualTo(19);
        assertThat(bouquetsOf(b)).isEqualTo(6);
        assertThat(friendOf(a, b).path("giftedToday").asBoolean()).isTrue();
        assertThat(friendOf(b, a).path("giftedToday").asBoolean()).isFalse();
        // 상대는 같은 날에도 나에게 줄 수 있음 · 점수는 한 쌍에 하루 하나라 그대로
        JsonNode again = flower(b, a, "b-1", 200);
        assertThat(again.path("bond").path("points").asInt()).isEqualTo(1);
        assertThat(again.path("bond").path("gained").asBoolean()).isFalse();
        assertThat(bouquetsOf(a)).isEqualTo(20);
        // 받은 사람 메일함에 남음 (섬에 없어도 다음 접속 때 봄)
        assertThat(db.sql("SELECT count(*) FROM player_mail WHERE player_id = ? AND kind = 'FLOWER_GIFT'").param(b.player).query(Integer.class).single()).isEqualTo(1);
        assertThat(friendOf(a, b).path("bond").asInt()).isEqualTo(1);
        assertThat(friendOf(b, a).path("bond").asInt()).isEqualTo(1);

        // 하루씩 넘기며 7점까지 (테스트용 날짜 넘기기) · 다음 날이면 같은 친구에게 다시 줄 수 있음
        for (int day = 2; day <= 6; day++) {
            yesterday(a, b);
            JsonNode r = flower(day % 2 == 0 ? a : b, day % 2 == 0 ? b : a, "d-" + day, 200);
            assertThat(r.path("bond").path("points").asInt()).isEqualTo(day);
            assertThat(r.path("bond").path("bestFriend").asBoolean()).isFalse();
        }
        yesterday(a, b);
        assertThat(friendOf(a, b).path("giftedToday").asBoolean()).isFalse();
        JsonNode seven = flower(a, b, "d-7", 200);
        assertThat(seven.path("bond").path("points").asInt()).isEqualTo(7);
        assertThat(seven.path("bond").path("becameBest").asBoolean()).isTrue();
        // 둘 다 베스트프렌드 · 축하 메일 · 친구 목록 맨 위
        User c = new User();
        a.ask(c, 201); c.call("POST", "/me/friends/" + a.player + "/accept", null, 200);
        assertThat(a.friends().path("friends").get(0).path("playerId").asText()).isEqualTo(b.player.toString());
        assertThat(friendOf(a, b).path("bestFriend").asBoolean()).isTrue();
        assertThat(friendOf(b, a).path("bestFriend").asBoolean()).isTrue();
        assertThat(friendOf(a, c).path("bestFriend").asBoolean()).isFalse();
        assertThat(a.friends().path("bestFriendPoints").asInt()).isEqualTo(7);
        for (User u : new User[] {a, b})
            assertThat(db.sql("SELECT count(*) FROM player_mail WHERE player_id = ? AND kind = 'BEST_FRIEND'").param(u.player).query(Integer.class).single()).isEqualTo(1);

        // 친구를 끊으면 점수 · 베스트프렌드도 처음부터
        a.call("DELETE", "/me/friends/" + b.player, null, 204);
        assertThat(flower(a, b, "after", 403).path("code").asText()).isEqualTo("NOT_FRIENDS");
        a.ask(b, 201); b.call("POST", "/me/friends/" + a.player + "/accept", null, 200);
        assertThat(friendOf(a, b).path("bond").asInt()).isZero();
        assertThat(friendOf(a, b).path("bestFriend").asBoolean()).isFalse();
    }

    /** 농부의마켓 부스 API: JSON 본문을 그대로 읽고(필드 생략 가능) 업무 오류는 코드로 돌려줌 · 광장 밖에서는 못 팖 */
    @Test void market_booth_api_reads_partial_bodies_and_reports_business_errors() throws Exception {
        User a = new User();
        assertThat(a.call("GET", "/me/market-booths/flower", null, 200).path("goods").get(0).path("price").asLong()).isEqualTo(150);
        assertThat(a.call("GET", "/me/market-booths/nope", null, 404).path("code").asText()).isEqualTo("BOOTH_NOT_FOUND");
        for (var c : new Object[][] {
                {"vegetable", Map.of("crops", java.util.List.of(Map.of("itemCode", "CROP_LETTUCE", "quantity", 1))), 403, "NOT_AT_MARKET"},
                {"ricecake", Map.of("all", true), 400, "BOOTH_DOES_NOT_BUY"}}) {
            var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/me/market-booths/" + c[0] + "/sell"))
                    .header("X-CSRF-TOKEN", a.token).header("Content-Type", "application/json").header("Idempotency-Key", "k-" + c[0]);
            var res = a.http.send(b.POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(c[1]))).build(), HttpResponse.BodyHandlers.ofString());
            assertThat(res.statusCode()).as("%s %s", c[0], res.body()).isEqualTo(c[2]);
            assertThat(json.readTree(res.body()).path("code").asText()).isEqualTo(c[3]);
        }
    }

    @Test void no_bouquet_means_no_gift() throws Exception {
        User a = new User(), b = new User();
        a.ask(b, 201); b.call("POST", "/me/friends/" + a.player + "/accept", null, 200);
        assertThat(flower(a, b, "none", 422).path("code").asText()).isEqualTo("INSUFFICIENT_ITEM");
        assertThat(friendOf(a, b).path("bond").asInt()).isZero();
    }
}
