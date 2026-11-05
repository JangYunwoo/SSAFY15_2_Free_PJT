package com.ssafy.seoulisland.learning;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Tag("postgres")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"test", "local"})
@org.springframework.test.context.ContextConfiguration(initializers = com.ssafy.seoulisland.support.PostgresInitializer.class)
class LearningPostgresTest {
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcClient db;
    @Autowired LearningService learning;
    @org.springframework.test.context.bean.override.mockito.MockitoBean LearningClock clock;
    @org.junit.jupiter.api.BeforeEach void useDatabaseTime() {
        org.mockito.Mockito.when(clock.now()).thenAnswer(invocation -> db.sql("SELECT clock_timestamp()").query(java.time.OffsetDateTime.class).single().toInstant());
    }
    static final String PASSWORD = "TestPassword123!";

    class Browser {
        final HttpClient http = HttpClient.newBuilder().cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL)).build();
        String csrf;
        JsonNode call(String method, String path, String key, Object body, int expected) throws Exception {
            var builder = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1" + path));
            if (csrf != null) builder.header("X-CSRF-TOKEN", csrf);
            if (key != null) builder.header("Idempotency-Key", key);
            if (body != null) builder.header("Content-Type", "application/json");
            var publisher = body == null ? HttpRequest.BodyPublishers.noBody()
                    : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body));
            var response = http.send(builder.method(method, publisher).build(), HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).as("%s %s: %s", method, path, response.body()).isEqualTo(expected);
            return response.body().isBlank() ? json.createObjectNode() : json.readTree(response.body());
        }
        void csrf() throws Exception { csrf = call("GET", "/auth/csrf", null, null, 200).path("token").asText(); }
    }

    class User extends Browser {
        final String login = "learn" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        UUID player;
        User() throws Exception {
            csrf();
            call("POST", "/auth/signup", null, Map.of("loginId", login, "password", PASSWORD, "nickname", login.substring(0, 8)), 201);
            csrf();
            var response = call("POST", "/auth/login", null, Map.of("loginId", login, "password", PASSWORD), 200);
            player = UUID.fromString(response.path("player").path("id").asText());
            csrf();
        }
    }

    @Test void start_restore_complete_claim_and_protect_ownership() throws Exception {
        User owner = new User(), other = new User();
        assertThat(owner.call("GET", "/me/learning", null, null, 200).path("title").asText()).isEqualTo("교육생");

        var started = owner.call("POST", "/me/learning/sessions", "start-1", Map.of("durationMinutes", 30), 201);
        UUID session = UUID.fromString(started.path("session").path("id").asText());
        assertThat(started.path("session").path("rewardXp").asInt()).isEqualTo(20);
        assertThat(owner.call("POST", "/me/learning/sessions", "start-1", Map.of("durationMinutes", 30), 201)).isEqualTo(started);
        owner.call("POST", "/me/learning/sessions", "start-2", Map.of("durationMinutes", 120), 409);
        owner.call("POST", "/me/learning/sessions", "client-clock", Map.of("durationMinutes", 30, "startedAt", "2099-01-01T00:00:00Z"), 400);
        owner.call("POST", "/me/learning/sessions/" + session + "/claim", "early", null, 409);
        other.call("POST", "/me/learning/sessions/" + session + "/claim", "steal", null, 404);

        db.sql("UPDATE learning_sessions SET started_at=now()-interval '31 minutes',completes_at=now()-interval '1 minute' WHERE id=?")
                .param(session).update();
        assertThat(owner.call("GET", "/me/learning", null, null, 200).path("session").path("status").asText()).isEqualTo("COMPLETED");
        var claimed = owner.call("POST", "/me/learning/sessions/" + session + "/claim", "claim-1", null, 200);
        assertThat(claimed.path("developmentXp").asInt()).isEqualTo(20);
        assertThat(claimed.has("titleChanged")).isTrue();
        assertThat(claimed.path("titleChanged").asBoolean()).isFalse();
        assertThat(claimed.has("incomeBonusPercent")).isTrue();
        assertThat(claimed.path("incomeBonusPercent").asInt()).isZero();
        assertThat(claimed.path("session").isNull()).isTrue();
        // 처음 30분 학습을 마치면 싸피 후드 (블루) 한 벌이 옷장에
        assertThat(claimed.path("giftItem").path("id").asText()).isEqualTo("ssafy_hood_blue");
        assertThat(claimed.path("giftItem").path("name").asText()).isEqualTo("싸피 후드 (블루)");
        assertThat(db.sql("SELECT quantity FROM customization_stock WHERE player_id=? AND item_code='ssafy_hood_blue'")
                .param(owner.player).query(Integer.class).single()).isEqualTo(1);
        assertThat(owner.call("POST", "/me/learning/sessions/" + session + "/claim", "claim-1", null, 200)).isEqualTo(claimed);
        owner.call("POST", "/me/learning/sessions/" + session + "/claim", "claim-2", null, 409);
        assertThat(db.sql("SELECT count(*) FROM development_xp_transactions WHERE session_id=?").param(session).query(Long.class).single()).isEqualTo(1);
        var publicTitles = new Browser().call("GET", "/learning/public/titles", null, null, 200);
        assertThat(publicTitles.toString()).contains(owner.login.substring(0, 8)).contains("교육생");
    }

    @Test void claim_reports_title_promotion_and_replays_the_same_result() throws Exception {
        User user = new User();
        db.sql("INSERT INTO development_xp_accounts(player_id,total_xp,updated_at) VALUES (?,180,now())")
                .param(user.player).update();
        var before = user.call("GET", "/me/learning", null, null, 200);
        assertThat(before.has("incomeBonusPercent")).isTrue();
        assertThat(before.path("incomeBonusPercent").asInt()).isZero();
        UUID session = UUID.fromString(user.call("POST", "/me/learning/sessions", "promotion-start",
                Map.of("durationMinutes", 30), 201).path("session").path("id").asText());
        db.sql("UPDATE learning_sessions SET started_at=now()-interval '31 minutes',completes_at=now()-interval '1 minute' WHERE id=?")
                .param(session).update();
        var claimed = user.call("POST", "/me/learning/sessions/" + session + "/claim", "promotion-claim", null, 200);
        assertThat(claimed.path("developmentXp").asInt()).isEqualTo(200);
        assertThat(claimed.path("title").asText()).isEqualTo("프로젝트 입문자");
        assertThat(claimed.path("previousTitle").asText()).isEqualTo("교육생");
        assertThat(claimed.path("titleChanged").asBoolean()).isTrue();
        assertThat(claimed.path("incomeBonusPercent").asInt()).isEqualTo(5);
        assertThat(user.call("POST", "/me/learning/sessions/" + session + "/claim", "promotion-claim", null, 200)).isEqualTo(claimed);
        assertThat(db.sql("SELECT total_xp FROM development_xp_accounts WHERE player_id=?").param(user.player).query(Integer.class).single()).isEqualTo(200);
    }

    @Test void daily_cap_is_reserved_by_the_server() throws Exception {
        java.time.Instant now = java.time.Instant.parse("2026-10-31T00:00:00Z");
        org.mockito.Mockito.when(clock.now()).thenReturn(now);
        User user = new User();
        int[] durations = {30, 120, 240, 480};
        int[] rewards = {20, 60, 100, 20};
        for (int i = 0; i < durations.length; i++) {
            var started = user.call("POST", "/me/learning/sessions", "cap-start-" + i,
                    Map.of("durationMinutes", durations[i]), 201);
            UUID session = UUID.fromString(started.path("session").path("id").asText());
            assertThat(started.path("session").path("rewardXp").asInt()).isEqualTo(rewards[i]);
            db.sql("UPDATE learning_sessions SET started_at=?::timestamptz-interval '9 hours',completes_at=?::timestamptz-interval '1 minute' WHERE id=?")
                    .params(now.toString(), now.toString(), session).update();
            var claimed = user.call("POST", "/me/learning/sessions/" + session + "/claim", "cap-claim-" + i, null, 200);
            // 싸피 후드는 첫 학습 때 한 번만
            assertThat(claimed.has("giftItem")).isEqualTo(i == 0);
        }
        assertThat(db.sql("SELECT quantity FROM customization_stock WHERE player_id=? AND item_code='ssafy_hood_blue'")
                .param(user.player).query(Integer.class).single()).isEqualTo(1);
        assertThat(user.call("GET", "/me/learning", null, null, 200).path("developmentXp").asInt()).isEqualTo(200);
        user.call("POST", "/me/learning/sessions", "cap-blocked", Map.of("durationMinutes", 30), 409);
    }

    @Test void parallel_claims_award_once() throws Exception {
        User user = new User();
        UUID session = UUID.fromString(user.call("POST", "/me/learning/sessions", "parallel-start", Map.of("durationMinutes", 30), 201)
                .path("session").path("id").asText());
        db.sql("UPDATE learning_sessions SET started_at=now()-interval '31 minutes',completes_at=now()-interval '1 minute' WHERE id=?")
                .param(session).update();

        var statuses = new ArrayList<Integer>();
        try (var pool = Executors.newFixedThreadPool(6)) {
            var gate = new CountDownLatch(1);
            var futures = new ArrayList<java.util.concurrent.Future<Integer>>();
            for (int i = 0; i < 6; i++) {
                final int n = i;
                futures.add(pool.submit(() -> {
                    gate.await();
                    try { return learning.claim(user.player, session, "parallel-" + n).status(); }
                    catch (ApiProblem problem) { return problem.status(); }
                }));
            }
            gate.countDown();
            for (var future : futures) statuses.add(future.get(15, TimeUnit.SECONDS));
        }
        assertThat(statuses.stream().filter(status -> status == 200).count()).isEqualTo(1);
        assertThat(statuses).allMatch(status -> status == 200 || status == 409);
        assertThat(db.sql("SELECT total_xp FROM development_xp_accounts WHERE player_id=?").param(user.player).query(Integer.class).single()).isEqualTo(20);
        assertThat(db.sql("SELECT count(*) FROM development_xp_transactions WHERE session_id=?").param(session).query(Long.class).single()).isEqualTo(1);
    }
}
