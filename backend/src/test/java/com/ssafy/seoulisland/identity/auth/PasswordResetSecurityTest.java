package com.ssafy.seoulisland.identity.auth;

import static java.nio.charset.StandardCharsets.ISO_8859_1;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.identity.AuthIdentityRepository;
import com.ssafy.seoulisland.identity.AuthProvider;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import java.io.ByteArrayInputStream;
import java.net.URI;
import java.util.Map;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class PasswordResetSecurityTest {

    private static final PasswordResetFlowTest.SmtpSink SMTP = PasswordResetFlowTest.SmtpSink.start();
    private static final String OLD_PASSWORD = "oldpass123";
    private static final String RESET_PASSWORD = "resetpass123";
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @DynamicPropertySource
    static void mail(DynamicPropertyRegistry registry) {
        registry.add("spring.mail.host", () -> "127.0.0.1");
        registry.add("spring.mail.port", SMTP::port);
    }

    @Value("${local.server.port}")
    int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired AuthService auth;
    @Autowired AuthIdentityRepository identities;
    @Autowired PasswordResetService resets;
    @Autowired TransactionTemplate tx;

    record Member(String loginId, String email, UUID accountId, UUID playerId, String cookie) {}

    private ApiClient api() {
        return new ApiClient(port);
    }

    private Member member() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String loginId = "reset" + suffix, email = loginId + "@example.com";
        var signup = api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId,
                "password", OLD_PASSWORD, "email", email), null);
        assertThat(signup.status()).isEqualTo(201);
        UUID playerId = UUID.fromString(signup.child("player").get("id").toString());
        UUID accountId = jdbc.queryForObject("SELECT account_id FROM players WHERE id = ?", UUID.class, playerId);
        var login = api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", OLD_PASSWORD), null);
        assertThat(login.status()).isEqualTo(200);
        return new Member(loginId, email, accountId, playerId, login.cookie());
    }

    private String request(Member member) throws Exception {
        assertThat(api().send("POST", "/api/v1/auth/password-reset", Map.of("email", member.email()), null).status()).isEqualTo(202);
        String raw = SMTP.received().poll(10, TimeUnit.SECONDS);
        assertThat(raw).isNotNull();
        var mail = new MimeMessage(Session.getInstance(new Properties()), new ByteArrayInputStream(raw.getBytes(ISO_8859_1)));
        String body = (String) mail.getContent();
        return body.replaceAll("(?s).*resetToken=([A-Za-z0-9_-]+).*", "$1");
    }

    private ApiClient.Res confirm(String token, String password) {
        return api().send("POST", "/api/v1/auth/password-reset/confirm", Map.of("token", token, "password", password), null);
    }

    private void assertOnlyResetPasswordWorks(Member member) {
        assertThat(api().send("POST", "/api/v1/auth/login", Map.of("loginId", member.loginId(), "password", OLD_PASSWORD), null).status())
                .isEqualTo(401);
        assertThat(api().send("POST", "/api/v1/auth/login", Map.of("loginId", member.loginId(), "password", RESET_PASSWORD), null).status())
                .isEqualTo(200);
    }

    @Test
    void replacementInvalidatesPreviousTokenAndOnlyTheDigestIsStored() throws Exception {
        Member member = member();
        String first = request(member);
        assertThat(jdbc.queryForObject("SELECT password_reset_hash FROM accounts WHERE id = ?", String.class, member.accountId()))
                .isEqualTo(ApiClient.sha256(first.getBytes(UTF_8))).isNotEqualTo(first);
        jdbc.update("UPDATE accounts SET password_reset_expires_at = now() + interval '28 minutes' WHERE id = ?", member.accountId());
        String replacement = request(member);
        assertThat(replacement).isNotEqualTo(first);
        assertThat(confirm(first, "replaced123").status()).isEqualTo(400);
        assertThat(confirm(replacement, RESET_PASSWORD).status()).isEqualTo(204);
        assertThat(jdbc.queryForObject("SELECT password_reset_hash IS NULL AND password_reset_expires_at IS NULL FROM accounts WHERE id = ?",
                Boolean.class, member.accountId())).isTrue();
        assertOnlyResetPasswordWorks(member);
    }

    @Test
    void expiredOrUnknownTokenCannotChangePasswordOrEndSessions() throws Exception {
        Member member = member();
        String token = request(member);
        jdbc.update("UPDATE accounts SET password_reset_expires_at = now() - interval '1 second' WHERE id = ?", member.accountId());
        assertThat(confirm(token, RESET_PASSWORD).status()).isEqualTo(400);
        assertThat(confirm("unknown-token", RESET_PASSWORD).status()).isEqualTo(400);
        assertThat(api().send("GET", "/api/v1/me", null, member.cookie()).status()).isEqualTo(200);
        assertThat(api().send("POST", "/api/v1/auth/login", Map.of("loginId", member.loginId(), "password", OLD_PASSWORD), null).status())
                .isEqualTo(200);
    }

    @Test
    void concurrentConfirmationConsumesTokenOnce() throws Exception {
        Member member = member();
        String token = request(member);
        try (var pool = Executors.newFixedThreadPool(2)) {
            CountDownLatch start = new CountDownLatch(1);
            var first = pool.submit(() -> { await(start); return confirm(token, RESET_PASSWORD); });
            var second = pool.submit(() -> { await(start); return confirm(token, "secondpass123"); });
            start.countDown();
            var firstResult = first.get(15, TimeUnit.SECONDS);
            var secondResult = second.get(15, TimeUnit.SECONDS);
            assertThat(new int[] {firstResult.status(), secondResult.status()}).containsExactlyInAnyOrder(204, 400);
            String winner = firstResult.status() == 204 ? RESET_PASSWORD : "secondpass123";
            assertThat(api().send("POST", "/api/v1/auth/login", Map.of("loginId", member.loginId(), "password", winner), null).status())
                    .isEqualTo(200);
        }
    }

    @Test
    void loginWithIdentityLoadedBeforeResetCannotRestoreOldPassword() throws Exception {
        rejectStaleCredentialWrite(false);
    }

    @Test
    void passwordChangeWithIdentityLoadedBeforeResetCannotReplaceNewPassword() throws Exception {
        rejectStaleCredentialWrite(true);
    }

    private void rejectStaleCredentialWrite(boolean changePassword) throws Exception {
        Member member = member();
        String token = request(member);
        CountDownLatch loaded = new CountDownLatch(1), resetCommitted = new CountDownLatch(1);
        try (var pool = Executors.newSingleThreadExecutor()) {
            var stale = pool.submit(() -> tx.executeWithoutResult(status -> {
                identities.findByProviderAndProviderSubject(AuthProvider.LOCAL, member.loginId()).orElseThrow();
                loaded.countDown();
                await(resetCommitted);
                if (changePassword) {
                    auth.changePassword(new PlayerPrincipal(member.accountId(), member.playerId(), "resident"), OLD_PASSWORD, "stalechange123");
                } else {
                    auth.login(member.loginId(), OLD_PASSWORD);
                }
            }));
            try {
                assertThat(loaded.await(10, TimeUnit.SECONDS)).isTrue();
                assertThat(confirm(token, RESET_PASSWORD).status()).isEqualTo(204);
            } finally {
                resetCommitted.countDown();
            }
            assertThatThrownBy(() -> stale.get(10, TimeUnit.SECONDS)).hasCauseInstanceOf(ApiV1Exception.class);
            assertOnlyResetPasswordWorks(member);
        }
    }

    @Test
    void onlyCommittedResetDisconnectsAnAuthenticatedIslandSocket() throws Exception {
        Member member = member();
        String token = request(member);
        try (var socket = new IslandConnection(member.cookie())) {
            assertThat(socket.messages.poll(5, TimeUnit.SECONDS).path("t").asString()).isEqualTo("welcome");
            tx.executeWithoutResult(status -> { resets.confirm(token, RESET_PASSWORD); status.setRollbackOnly(); });
            assertThat(socket.closed.await(200, TimeUnit.MILLISECONDS)).isFalse();
            assertThat(api().send("GET", "/api/v1/me", null, member.cookie()).status()).isEqualTo(200);
            assertThat(confirm(token, RESET_PASSWORD).status()).isEqualTo(204);
            assertThat(socket.closed.await(5, TimeUnit.SECONDS)).isTrue();
            assertThat(socket.messages).anySatisfy(message -> {
                assertThat(message.path("t").asString()).isEqualTo("bye");
                assertThat(message.path("reason").asString()).isEqualTo("password_reset");
            });
            assertThat(api().send("GET", "/api/v1/me", null, member.cookie()).status()).isEqualTo(401);
        }
    }

    private static void await(CountDownLatch latch) {
        try {
            if (!latch.await(10, TimeUnit.SECONDS)) throw new AssertionError("Timed out waiting for concurrent transaction");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    private final class IslandConnection extends TextWebSocketHandler implements AutoCloseable {
        final BlockingQueue<JsonNode> messages = new LinkedBlockingQueue<>();
        final CountDownLatch closed = new CountDownLatch(1);
        final WebSocketSession session;

        IslandConnection(String cookie) throws Exception {
            var headers = new WebSocketHttpHeaders();
            headers.add("Cookie", cookie);
            session = new StandardWebSocketClient().execute(this, headers, URI.create("ws://localhost:" + port + "/ws/island"))
                    .get(5, TimeUnit.SECONDS);
            session.sendMessage(new TextMessage("{\"t\":\"hello\",\"name\":\"resident\",\"look\":{},\"pl\":\"world\"}"));
        }

        @Override
        protected void handleTextMessage(WebSocketSession session, TextMessage message) {
            messages.add(JSON.readTree(message.getPayload()));
        }

        @Override
        public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
            closed.countDown();
        }

        @Override
        public void close() throws Exception {
            session.close();
        }
    }
}
