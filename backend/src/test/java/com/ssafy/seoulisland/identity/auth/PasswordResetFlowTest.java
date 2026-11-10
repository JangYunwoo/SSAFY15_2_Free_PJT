package com.ssafy.seoulisland.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class PasswordResetFlowTest {

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlatformTransactionManager transactions;

    private record Member(String loginId, String nickname, String email, UUID accountId) {}

    @Test
    @DisplayName("초기화 전에 시작한 로그인의 시각 저장이 초기화된 비밀번호를 되돌리지 않는다")
    void loginBookkeepingDoesNotRestoreOldPassword() {
        ApiClient api = new ApiClient(port);
        Member member = signup(api);
        String temporaryPassword = new TransactionTemplate(transactions).execute(status -> {
            auth.login(member.loginId(), "oldpass123");
            return reset(api, member, member.email());
        });
        assertThat(api.send("POST", "/api/v1/auth/login",
                Map.of("loginId", member.loginId(), "password", "oldpass123"), null).status()).isEqualTo(401);
        login(api, member, temporaryPassword);
    }

    @Test
    @DisplayName("닉네임과 가입 이메일이 일치하면 임시 비밀번호로 초기화하고 기존 세션을 모두 만료한다")
    void resetMatchingMember() {
        ApiClient api = new ApiClient(port);
        Member member = signup(api);
        String firstSession = login(api, member, "oldpass123");
        String secondSession = login(api, member, "oldpass123");
        jdbc.update("UPDATE accounts SET password_reset_hash = ?, password_reset_expires_at = now() + interval '30 minutes' WHERE id = ?",
                "a".repeat(64), member.accountId());

        String temporaryPassword = reset(api, member, member.email().toUpperCase(Locale.ROOT));
        assertThat(passwordHash(member)).isNotEqualTo(temporaryPassword);
        assertThat(jdbc.queryForObject("SELECT password_reset_hash IS NULL AND password_reset_expires_at IS NULL FROM accounts WHERE id = ?",
                Boolean.class, member.accountId())).isTrue();
        for (String session : List.of(firstSession, secondSession)) {
            assertThat(api.send("GET", "/api/v1/me", null, session).status()).isEqualTo(401);
        }
        assertThat(api.send("POST", "/api/v1/auth/login",
                Map.of("loginId", member.loginId(), "password", "oldpass123"), null).status()).isEqualTo(401);
        assertThat(api.send("POST", "/api/v1/auth/login",
                Map.of("loginId", member.loginId(), "password", "test1234"), null).status()).isEqualTo(401);
        login(api, member, temporaryPassword);
        String replacement = reset(api, member, member.email());
        assertThat(replacement).isNotEqualTo(temporaryPassword);
        assertThat(api.send("POST", "/api/v1/auth/login",
                Map.of("loginId", member.loginId(), "password", temporaryPassword), null).status()).isEqualTo(401);
        login(api, member, replacement);
    }

    @Test
    @DisplayName("닉네임과 이메일이 다른 계정을 가리키면 비밀번호와 세션을 유지한다")
    void rejectMismatchedMembers() {
        ApiClient api = new ApiClient(port);
        Member member = signup(api), other = signup(api);
        String session = login(api, member, "oldpass123");
        String before = passwordHash(member);
        for (Map<String, String> request : List.of(
                Map.of("nickname", "없는주민", "email", member.email()),
                Map.of("nickname", member.nickname(), "email", "nobody@example.com"),
                Map.of("nickname", member.nickname(), "email", other.email()),
                Map.of("nickname", other.nickname(), "email", member.email()))) {
            var result = api.send("POST", "/api/v1/auth/password-reset", request, null);
            assertThat(result.status()).isEqualTo(400);
            assertThat(result.code()).isEqualTo("INVALID_REQUEST");
            assertThat(result.body().get("message")).isEqualTo("닉네임과 이메일이 일치하지 않아요.");
        }
        assertThat(passwordHash(member)).isEqualTo(before);
        assertThat(api.send("GET", "/api/v1/me", null, session).status()).isEqualTo(200);
        login(api, member, "oldpass123");
        login(api, other, "oldpass123");
    }

    @Test
    @DisplayName("비활성 계정과 OAuth 전용 계정과 가입 이메일이 없는 계정은 초기화하지 않는다")
    void rejectIneligibleMembers() {
        ApiClient api = new ApiClient(port);
        for (String kind : List.of("SUSPENDED", "DELETED", "GITLAB", "NO_EMAIL")) {
            Member member = signup(api);
            String before = passwordHash(member);
            if (kind.equals("GITLAB")) {
                jdbc.update("UPDATE auth_identities SET provider = 'GITLAB' WHERE account_id = ?", member.accountId());
            } else if (kind.equals("NO_EMAIL")) {
                jdbc.update("UPDATE accounts SET email = NULL WHERE id = ?", member.accountId());
            } else {
                jdbc.update("UPDATE accounts SET status = ? WHERE id = ?", kind, member.accountId());
            }
            var result = api.send("POST", "/api/v1/auth/password-reset",
                    Map.of("nickname", member.nickname(), "email", member.email()), null);
            assertThat(result.status()).as(kind).isEqualTo(400);
            assertThat(result.code()).isEqualTo("INVALID_REQUEST");
            assertThat(passwordHash(member)).isEqualTo(before);
        }
    }

    @Test
    @DisplayName("이메일은 소문자로 저장하며 중복 가입과 잘못된 초기화 입력을 거절한다")
    void validateEmailAndResetRequest() {
        ApiClient api = new ApiClient(port);
        Member member = signup(api);
        assertThat(jdbc.queryForObject("SELECT email FROM accounts WHERE id = ?", String.class, member.accountId()))
                .isEqualTo(member.email().toLowerCase(Locale.ROOT));
        assertThat(api.send("POST", "/api/v1/auth/signup",
                Map.of("loginId", "x" + member.loginId(), "password", "oldpass123", "email", member.email().toLowerCase(Locale.ROOT)), null).code())
                .isEqualTo("ALREADY_CLAIMED");
        for (Map<String, String> request : List.of(
                Map.<String, String>of(),
                Map.of("email", member.email()),
                Map.of("nickname", member.nickname()),
                Map.of("nickname", " ", "email", member.email()),
                Map.of("nickname", "가".repeat(9), "email", member.email()),
                Map.of("nickname", member.nickname(), "email", ""),
                Map.of("nickname", member.nickname(), "email", "invalid"),
                Map.of("nickname", member.nickname(), "email", "a".repeat(243) + "@example.com"))) {
            assertThat(api.send("POST", "/api/v1/auth/password-reset", request, null).status()).isEqualTo(400);
        }
        login(api, member, "oldpass123");
    }

    private String reset(ApiClient api, Member member, String email) {
        var result = api.send("POST", "/api/v1/auth/password-reset",
                Map.of("nickname", member.nickname(), "email", email), null);
        assertThat(result.status()).isEqualTo(200);
        String password = (String) result.body().get("temporaryPassword");
        assertThat(password).matches("[A-Za-z0-9]{12,20}");
        return password;
    }

    private Member signup(ApiClient api) {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String loginId = "pw" + suffix, email = "Reset." + suffix + "@Example.com";
        assertThat(api.send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "nickname", suffix, "password", "oldpass123", "email", email), null).status())
                .isEqualTo(201);
        UUID accountId = jdbc.queryForObject("SELECT account_id FROM auth_identities WHERE provider_subject = ?", UUID.class, loginId);
        return new Member(loginId, suffix, email, accountId);
    }

    private String login(ApiClient api, Member member, String password) {
        var result = api.send("POST", "/api/v1/auth/login", Map.of("loginId", member.loginId(), "password", password), null);
        assertThat(result.status()).isEqualTo(200);
        assertThat(result.cookie()).isNotNull();
        return result.cookie();
    }

    private String passwordHash(Member member) {
        return jdbc.queryForObject("SELECT password_hash FROM auth_identities WHERE account_id = ?", String.class, member.accountId());
    }
}
