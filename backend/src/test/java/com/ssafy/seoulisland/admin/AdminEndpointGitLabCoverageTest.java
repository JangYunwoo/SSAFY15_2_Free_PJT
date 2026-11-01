package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.TestPropertySource;

/**
 * GitLab 로그인이 켜진 설정: 게임 계정에 ADMIN 역할이 있어도 허용 목록 GitLab 아이디가 아니면
 * 경로 안전망 · 컨트롤러 검사 · actuator 모두 403 (9번 2-a).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
@TestPropertySource(properties = {
        "app.admin.gitlab.base-url=http://127.0.0.1:9",
        "app.admin.gitlab.client-id=test-app",
        "app.admin.gitlab.client-secret=test-secret",
        "app.admin.gitlab.redirect-uri=https://admin.test/api/v1/admin/auth/gitlab/callback",
        "app.admin.gitlab.allowed-users=someone-else"})
class AdminEndpointGitLabCoverageTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Test
    @DisplayName("허용 목록에 없는 ADMIN 계정은 관리자 API · 메트릭 403 NOT_OWNER")
    void 허용_목록_밖_관리자() throws Exception {
        ApiClient api = new ApiClient(port);
        Who admin = new AdminFixtures(api, jdbc).admin();
        assertThat(jdbc.queryForObject("SELECT role FROM accounts WHERE id = ?", String.class, admin.accountId())).isEqualTo("ADMIN");
        for (String path : List.of("/api/v1/admin/players?q=a", "/api/v1/admin/audit", "/api/v1/admin/ops/status",
                "/api/v1/admin/market/metrics", "/api/v1/admin/npc/stats", "/api/v1/admin/race-seasons")) {
            ApiClient.Res res = api.send("GET", path, null, admin.cookie());
            assertThat(res.status()).as(path).isEqualTo(403);
            assertThat(res.code()).as(path).isEqualTo("NOT_OWNER");
        }
        HttpResponse<String> metrics = HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/actuator/metrics"))
                .header("X-Forwarded-For", "203.0.113.9").header("Cookie", admin.cookie()).GET().build(), HttpResponse.BodyHandlers.ofString());
        assertThat(metrics.statusCode()).isEqualTo(403);
    }
}
