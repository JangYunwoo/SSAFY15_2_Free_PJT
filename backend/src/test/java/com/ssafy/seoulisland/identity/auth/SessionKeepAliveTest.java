package com.ssafy.seoulisland.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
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

import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.json.JsonMapper;

/** 오래 켜 둔 화면의 로그인 유지 (hotfix/keep-session): keepalive 가 세션 시간과 쿠키 수명을 다시 늘린다 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class SessionKeepAliveTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private PlatformTransactionManager txManager;

    @Test
    @DisplayName("세션 갱신 UPDATE 가 도는 트랜잭션만 커밋이 디스크 확정을 기다리지 않는다 (다음 트랜잭션은 다시 기다린다)")
    void sessionTouchCommitsWithoutWaitingForDiskOnlyInItsOwnTransaction() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        HttpResponse<String> signup = send("POST", "/api/v1/auth/signup",
                Map.of("loginId", "tc" + suffix, "password", "carcarcar1", "nickname", suffix), null);
        assertThat(signup.statusCode()).isEqualTo(201);
        String playerId = JSON.readTree(signup.body()).path("player").path("id").stringValue();
        String cookie = sessionCookie(send("POST", "/api/v1/auth/login",
                Map.of("loginId", "tc" + suffix, "password", "carcarcar1"), null));
        Map<String, Object> row = jdbc.queryForMap("SELECT primary_id, session_id, max_inactive_interval, expiry_time"
                + " FROM spring_session WHERE principal_name = ?", playerId);
        String sql = SessionTouchCommitConfig.UPDATE_SESSION_QUERY.replace("%TABLE_NAME%", "SPRING_SESSION");
        TransactionTemplate tx = new TransactionTemplate(txManager);

        long now = System.currentTimeMillis();
        String inside = tx.execute(status -> {
            assertThat(jdbc.queryForObject("SHOW synchronous_commit", String.class)).as("UPDATE 전").isEqualTo("on");
            int updated = jdbc.update(sql, row.get("session_id"), now, row.get("max_inactive_interval"),
                    row.get("expiry_time"), playerId, row.get("primary_id"));
            assertThat(updated).as("세션 한 줄은 그대로 갱신된다").isEqualTo(1);
            return jdbc.queryForObject("SHOW synchronous_commit", String.class);
        });
        assertThat(inside).as("같은 트랜잭션 안").isEqualTo("off");
        String after = tx.execute(status -> jdbc.queryForObject("SHOW synchronous_commit", String.class));
        assertThat(after)
                .as("다음 트랜잭션 (코인 거래 등)은 다시 디스크 확정을 기다린다").isEqualTo("on");
        assertThat(jdbc.queryForObject("SELECT last_access_time FROM spring_session WHERE principal_name = ?",
                Long.class, playerId)).isEqualTo(now);
        assertThat(send("GET", "/api/v1/me", null, cookie).statusCode()).as("세션은 계속 쓸 수 있다").isEqualTo(200);
    }

    @Test
    @DisplayName("로그인한 화면이 keepalive 를 부르면 세션 마지막 사용 시각과 쿠키 수명이 지금부터 다시 센다")
    void keepAliveExtendsSessionAndCookie() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String loginId = "ka" + suffix;
        HttpResponse<String> signup = send("POST", "/api/v1/auth/signup",
                Map.of("loginId", loginId, "password", "carcarcar1", "nickname", suffix), null);
        assertThat(signup.statusCode()).isEqualTo(201);
        String playerId = JSON.readTree(signup.body()).path("player").path("id").stringValue();
        HttpResponse<String> login = send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", "carcarcar1"), null);
        assertThat(login.statusCode()).isEqualTo(200);
        String cookie = sessionCookie(login);
        assertThat(cookie).isNotNull();

        // 오래 가만히 있었던 것처럼 마지막 사용 시각을 1시간 전으로
        long hourAgo = System.currentTimeMillis() - Duration.ofHours(1).toMillis();
        jdbc.update("UPDATE spring_session SET last_access_time = ?, expiry_time = ? + max_inactive_interval * 1000"
                + " WHERE principal_name = ?", hourAgo, hourAgo, playerId);

        HttpResponse<String> alive = send("POST", "/api/v1/auth/keepalive", null, cookie);
        assertThat(alive.statusCode()).isEqualTo(204);
        assertThat(alive.headers().allValues("Set-Cookie")).as("쿠키 수명을 다시 내려 준다")
                .anyMatch(v -> v.startsWith("SEOULISLAND_SESSION=") && v.contains("Max-Age=" + Duration.ofDays(7).toSeconds()));
        Long last = jdbc.queryForObject("SELECT max(last_access_time) FROM spring_session WHERE principal_name = ?",
                Long.class, playerId);
        assertThat(last).isGreaterThan(System.currentTimeMillis() - Duration.ofMinutes(5).toMillis());

        assertThat(send("GET", "/api/v1/me", null, cookie).statusCode()).isEqualTo(200);
    }

    @Test
    @DisplayName("로그인하지 않았으면 keepalive 는 401 (세션을 새로 만들지 않는다)")
    void keepAliveNeedsLogin() {
        HttpResponse<String> res = send("POST", "/api/v1/auth/keepalive", null, null);
        assertThat(res.statusCode()).isEqualTo(401);
    }

    private HttpResponse<String> send(String method, String path, Object body, String cookie) {
        HttpRequest.Builder req = HttpRequest.newBuilder().uri(URI.create("http://localhost:" + port + path))
                .timeout(Duration.ofSeconds(20)).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody()
                        : HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
        if (cookie != null) {
            req.header("Cookie", cookie);
        }
        try {
            return client.send(req.build(), HttpResponse.BodyHandlers.ofString());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static String sessionCookie(HttpResponse<?> res) {
        return res.headers().allValues("Set-Cookie").stream().filter(v -> v.startsWith("SEOULISLAND_SESSION="))
                .map(v -> v.indexOf(';') < 0 ? v : v.substring(0, v.indexOf(';'))).findFirst().orElse(null);
    }
}
