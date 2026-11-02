package com.ssafy.seoulisland.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.after;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;

import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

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

    @MockitoBean
    private JavaMailSender mail;

    @Test
    @DisplayName("가입 이메일로 받은 링크로 비밀번호를 바꾸면 새 비밀번호로만 로그인되고 링크는 한 번만 쓴다")
    void 이메일로_비밀번호_재설정() {
        ApiClient api = new ApiClient(port);
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String loginId = "pw" + suffix, email = "Reset." + suffix + "@Example.com";

        assertThat(api.send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", "oldpass123", "email", email), null).status()).isEqualTo(201);
        assertThat(jdbc.queryForObject("SELECT a.email FROM accounts a JOIN auth_identities i ON i.account_id = a.id WHERE i.provider_subject = ?",
                String.class, loginId)).as("소문자로 저장").isEqualTo(email.toLowerCase());
        assertThat(api.send("POST", "/api/v1/auth/signup",
                Map.of("loginId", "x" + loginId, "password", "oldpass123", "email", email.toLowerCase()), null).code())
                .as("같은 이메일 재가입").isEqualTo("ALREADY_CLAIMED");
        String oldSession = api.send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "oldpass123"), null).cookie();

        assertThat(api.send("POST", "/api/v1/auth/password-reset", Map.of("email", "nobody" + suffix + "@example.com"), null).status())
                .as("없는 이메일도 같은 응답").isEqualTo(202);
        assertThat(api.send("POST", "/api/v1/auth/password-reset", Map.of("email", email), null).status()).isEqualTo(202);
        ArgumentCaptor<SimpleMailMessage> sent = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mail, timeout(5_000)).send(sent.capture());
        assertThat(sent.getValue().getTo()).containsExactly(email.toLowerCase());
        assertThat(sent.getValue().getText()).contains(loginId);
        String token = sent.getValue().getText().replaceAll("(?s).*resetToken=([A-Za-z0-9_-]+).*", "$1");

        clearInvocations(mail);
        api.send("POST", "/api/v1/auth/password-reset", Map.of("email", email), null);
        verify(mail, after(500).never()).send(any(SimpleMailMessage.class));

        assertThat(api.send("POST", "/api/v1/auth/password-reset/confirm", Map.of("token", token, "password", "short"), null).status())
                .isEqualTo(400);
        assertThat(api.send("POST", "/api/v1/auth/password-reset/confirm", Map.of("token", token, "password", "newpass123"), null).status())
                .isEqualTo(204);
        assertThat(api.send("GET", "/api/v1/me", null, oldSession).status()).as("전에 로그인한 세션은 끊긴다").isEqualTo(401);
        assertThat(api.send("POST", "/api/v1/auth/password-reset/confirm", Map.of("token", token, "password", "again1234"), null).status())
                .as("링크는 한 번만").isEqualTo(400);
        assertThat(api.send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "oldpass123"), null).status()).isEqualTo(401);
        assertThat(api.send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "newpass123"), null).status()).isEqualTo(200);
    }
}
