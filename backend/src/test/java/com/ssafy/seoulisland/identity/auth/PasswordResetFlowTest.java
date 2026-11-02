package com.ssafy.seoulisland.identity.auth;

import static java.nio.charset.StandardCharsets.ISO_8859_1;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Map;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;

import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;

/**
 * 비밀번호 찾기 전체 흐름. 메일은 목(mock)이 아니라 테스트 안의 SMTP 서버로 실제로 보낸다:
 * spring.mail.host 만 주면 JavaMailSender 가 생기고 SMTP 대화를 거쳐 메일이 나가는지까지 본다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class PasswordResetFlowTest {

    private static final SmtpSink SMTP = SmtpSink.start();

    @DynamicPropertySource
    static void mail(DynamicPropertyRegistry registry) {
        registry.add("spring.mail.host", () -> "127.0.0.1");
        registry.add("spring.mail.port", SMTP::port);
        registry.add("app.password-reset.from", () -> "noreply@dongle.test");
    }

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    @DisplayName("가입 이메일로 받은 링크로 비밀번호를 바꾸면 새 비밀번호로만 로그인되고 링크는 한 번만 쓴다")
    void 이메일로_비밀번호_재설정() throws Exception {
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
        String raw = SMTP.received.poll(10, TimeUnit.SECONDS);
        assertThat(raw).as("SMTP 서버가 메일을 받음").isNotNull();
        MimeMessage mail = new MimeMessage(Session.getInstance(new Properties()), new ByteArrayInputStream(raw.getBytes(ISO_8859_1)));
        assertThat(mail.getAllRecipients()).extracting(Object::toString).containsExactly(email.toLowerCase());
        assertThat(mail.getFrom()).extracting(Object::toString).containsExactly("noreply@dongle.test");
        assertThat(mail.getSubject()).isEqualTo("[동글스울] 비밀번호 재설정 안내");
        String body = (String) mail.getContent();
        assertThat(body).contains(loginId).contains("http://localhost:5173/?resetToken=");
        assertThat(SMTP.received).as("없는 이메일로는 메일이 나가지 않음").isEmpty();
        String token = body.replaceAll("(?s).*resetToken=([A-Za-z0-9_-]+).*", "$1");

        api.send("POST", "/api/v1/auth/password-reset", Map.of("email", email), null);
        assertThat(SMTP.received.poll(1, TimeUnit.SECONDS)).as("1분 안에 다시 요청하면 또 보내지 않음").isNull();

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

    /** 받은 메일 원문(DATA)을 큐에 넣기만 하는 최소 SMTP 서버. 인증 · TLS 없이 모든 명령에 250 으로 답한다. */
    record SmtpSink(ServerSocket server, BlockingQueue<String> received) {

        static SmtpSink start() {
            try {
                SmtpSink sink = new SmtpSink(new ServerSocket(0), new LinkedBlockingQueue<>());
                Thread.startVirtualThread(sink::serve);
                return sink;
            } catch (IOException e) {
                throw new IllegalStateException(e);
            }
        }

        int port() {
            return server.getLocalPort();
        }

        private void serve() {
            while (!server.isClosed()) {
                try (Socket socket = server.accept()) {
                    BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), ISO_8859_1));
                    OutputStream out = socket.getOutputStream();
                    reply(out, "220 sink");
                    for (String line; (line = in.readLine()) != null;) {
                        String command = line.toUpperCase();
                        if (command.startsWith("DATA")) {
                            reply(out, "354 go");
                            StringBuilder data = new StringBuilder();
                            for (String l; (l = in.readLine()) != null && !l.equals(".");) {
                                data.append(l.startsWith("..") ? l.substring(1) : l).append("\r\n");
                            }
                            received.add(data.toString());
                            reply(out, "250 queued");
                        } else if (command.startsWith("QUIT")) {
                            reply(out, "221 bye");
                            break;
                        } else {
                            reply(out, "250 ok");
                        }
                    }
                } catch (IOException e) {
                    // 연결이 끊긴 경우. 다음 연결을 기다린다
                }
            }
        }

        private static void reply(OutputStream out, String line) throws IOException {
            out.write((line + "\r\n").getBytes(ISO_8859_1));
            out.flush();
        }
    }
}
