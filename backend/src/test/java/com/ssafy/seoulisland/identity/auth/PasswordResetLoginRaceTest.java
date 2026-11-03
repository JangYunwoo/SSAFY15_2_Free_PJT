package com.ssafy.seoulisland.identity.auth;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;

import com.ssafy.seoulisland.racing.league.RacingRewardService;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class PasswordResetLoginRaceTest {

    private static final String OLD_PASSWORD = "oldpass123";
    private static final String NEW_PASSWORD = "resetpass123";

    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate jdbc;
    @MockitoSpyBean AuthService auth;
    @MockitoSpyBean PasswordEncoder encoder;
    @MockitoSpyBean RacingRewardService rewards;

    record Member(String loginId, UUID playerId, String token) {}

    @ParameterizedTest
    @ValueSource(strings = {"/api/v1/auth/login", "/api/v1/auth/log%69n"})
    void resetRevokesLoginPausedAfterCredentialCheckBeforeSessionPersistence(String loginPath) throws Exception {
        Member member = member();
        CountDownLatch checked = new CountDownLatch(1), resume = new CountDownLatch(1);
        doAnswer(invocation -> {
            checked.countDown();
            awaitLatch(resume);
            return invocation.callRealMethod();
        }).when(auth).authenticationFor(any(PlayerPrincipal.class));

        try (var pool = Executors.newFixedThreadPool(2)) {
            var login = pool.submit(() -> api().send("POST", loginPath,
                    Map.of("loginId", member.loginId(), "password", OLD_PASSWORD), null));
            try {
                assertThat(checked.await(10, TimeUnit.SECONDS)).isTrue();
                var reset = pool.submit(() -> reset(member));
                await().atMost(Duration.ofSeconds(10)).until(() -> reset.isDone() || resetWaitsForCredentialLock());
                resume.countDown();
                var session = login.get(15, TimeUnit.SECONDS);
                assertThat(session.status()).isEqualTo(200);
                assertThat(session.cookie()).isNotNull();
                assertThat(reset.get(15, TimeUnit.SECONDS).status()).isEqualTo(204);
                assertThat(api().send("GET", "/api/v1/me", null, session.cookie()).status())
                        .as("a password reset must revoke even a login whose session was saved after credential checking")
                        .isEqualTo(401);
                assertThat(login(member, OLD_PASSWORD).status()).isEqualTo(401);
                assertThat(login(member, NEW_PASSWORD).status()).isEqualTo(200);
            } finally {
                resume.countDown();
            }
        }
    }

    @Test
    void resetBeforeCredentialUpdateRejectsTheInFlightHttpLogin() throws Exception {
        Member member = member();
        CountDownLatch checked = new CountDownLatch(1), resume = new CountDownLatch(1);
        doAnswer(invocation -> {
            boolean matches = (boolean) invocation.callRealMethod();
            checked.countDown();
            awaitLatch(resume);
            return matches;
        }).when(encoder).matches(eq(OLD_PASSWORD), anyString());

        try (var pool = Executors.newSingleThreadExecutor()) {
            var login = pool.submit(() -> login(member, OLD_PASSWORD));
            try {
                assertThat(checked.await(10, TimeUnit.SECONDS)).isTrue();
                assertThat(reset(member).status()).isEqualTo(204);
            } finally {
                resume.countDown();
            }
            var rejected = login.get(15, TimeUnit.SECONDS);
            assertThat(rejected.status()).isEqualTo(401);
            assertThat(rejected.code()).isEqualTo("AUTH_REQUIRED");
            assertThat(rejected.cookie()).isNull();
            assertThat(login(member, NEW_PASSWORD).status()).isEqualTo(200);
        }
    }

    @Test
    void failedAdminProgressFillDoesNotRollbackSuccessfulLogin() {
        Member member = member();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", member.playerId());
        doAnswer(invocation -> { throw new IllegalStateException("progress fill unavailable"); })
                .when(rewards).grantAllPromotions(member.playerId());

        var session = login(member, OLD_PASSWORD);
        assertThat(session.status()).isEqualTo(200);
        assertThat(api().send("GET", "/api/v1/me", null, session.cookie()).status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT last_login_at IS NOT NULL FROM auth_identities WHERE provider_subject = ?",
                Boolean.class, member.loginId())).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM main_story_progress WHERE player_id = ?",
                String.class, member.playerId())).isNotEqualTo("COMPLETED");
    }

    @Test
    void adminProgressCompletesBeforeLoginResponseWithoutChangingThePlayerSummary() {
        Member member = member();
        jdbc.update("UPDATE accounts SET role = 'ADMIN' WHERE id = (SELECT account_id FROM players WHERE id = ?)", member.playerId());

        var session = login(member, OLD_PASSWORD);
        assertThat(session.status()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT status FROM main_story_progress WHERE player_id = ?",
                String.class, member.playerId())).isEqualTo("COMPLETED");
        var me = api().send("GET", "/api/v1/me", null, session.cookie());
        assertThat(me.status()).isEqualTo(200);
        assertThat(session.child("player")).isEqualTo(me.child("player"));
    }

    @Test
    void invalidLoginKeepsValidationAndCredentialErrorResponses() {
        Member member = member();
        assertThat(login(member, "wrongpass123").status()).isEqualTo(401);
        assertThat(api().send("POST", "/api/v1/auth/login", Map.of("loginId", member.loginId()), null).status()).isEqualTo(400);
        assertThat(jdbc.queryForObject("SELECT last_login_at FROM auth_identities WHERE provider_subject = ?",
                java.sql.Timestamp.class, member.loginId())).isNull();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM spring_session WHERE principal_name = ?",
                Integer.class, member.playerId().toString())).isZero();
        var session = login(member, OLD_PASSWORD);
        assertThat(session.status()).isEqualTo(200);
        assertThat(api().send("POST", "/api/v1/auth/login",
                Map.of("loginId", member.loginId(), "password", "wrongpass123"), session.cookie()).status()).isEqualTo(401);
        assertThat(api().send("GET", "/api/v1/me", null, session.cookie()).status()).isEqualTo(200);
    }

    private boolean resetWaitsForCredentialLock() {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM pg_stat_activity
                 WHERE datname = current_database() AND wait_event_type = 'Lock'
                   AND query LIKE 'UPDATE auth_identities SET password_hash =%')
                """, Boolean.class));
    }

    private Member member() {
        String loginId = "race" + UUID.randomUUID().toString().substring(0, 8);
        var signup = api().send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", OLD_PASSWORD), null);
        assertThat(signup.status()).isEqualTo(201);
        UUID playerId = UUID.fromString(signup.child("player").get("id").toString());
        String token = UUID.randomUUID().toString();
        jdbc.update("""
                UPDATE accounts SET password_reset_hash = ?, password_reset_expires_at = now() + interval '30 minutes'
                 WHERE id = (SELECT account_id FROM players WHERE id = ?)
                """, ApiClient.sha256(token.getBytes(UTF_8)), playerId);
        return new Member(loginId, playerId, token);
    }

    private ApiClient api() {
        return new ApiClient(port);
    }

    private ApiClient.Res login(Member member, String password) {
        return api().send("POST", "/api/v1/auth/login", Map.of("loginId", member.loginId(), "password", password), null);
    }

    private ApiClient.Res reset(Member member) {
        return api().send("POST", "/api/v1/auth/password-reset/confirm", Map.of("token", member.token(), "password", NEW_PASSWORD), null);
    }

    private static void awaitLatch(CountDownLatch latch) throws InterruptedException {
        if (!latch.await(15, TimeUnit.SECONDS)) throw new AssertionError("Timed out waiting for login request");
    }
}
