package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.AfterAll;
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

/**
 * 관리자 GitLab 로그인: 가짜 GitLab 서버로 OAuth 왕복을 해 본다.
 * 허용 목록에 있으면 관리자 세션, 없거나 state 가 틀리면 세션 없음, 게임 계정 ADMIN 은 더 이상 관리자가 아님.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class GitLabLoginTest {

    /** 가짜 GitLab: /oauth/token 은 code 를 토큰으로, /api/v4/user 는 그 토큰의 사용자를 돌려준다 */
    static final HttpServer FAKE;
    static final AtomicReference<String> USER = new AtomicReference<>("teamone");
    static final AtomicReference<String> LAST_TOKEN_FORM = new AtomicReference<>("");

    static {
        try {
            FAKE = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        FAKE.createContext("/oauth/token", ex -> {
            LAST_TOKEN_FORM.set(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] body = "{\"access_token\":\"tok-123\",\"token_type\":\"Bearer\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, body.length);
            ex.getResponseBody().write(body);
            ex.close();
        });
        FAKE.createContext("/api/v4/user", ex -> {
            boolean ok = "Bearer tok-123".equals(ex.getRequestHeaders().getFirst("Authorization"));
            byte[] body = ("{\"id\":7,\"username\":\"" + USER.get() + "\",\"state\":\"active\"}").getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(ok ? 200 : 401, body.length);
            ex.getResponseBody().write(body);
            ex.close();
        });
        FAKE.start();
    }

    @AfterAll
    static void stop() {
        FAKE.stop(0);
    }

    @DynamicPropertySource
    static void gitlab(DynamicPropertyRegistry r) {
        r.add("app.admin.gitlab.base-url", () -> "http://127.0.0.1:" + FAKE.getAddress().getPort());
        r.add("app.admin.gitlab.client-id", () -> "test-app");
        r.add("app.admin.gitlab.client-secret", () -> "test-secret");
        r.add("app.admin.gitlab.redirect-uri", () -> "https://admin.test/api/v1/admin/auth/gitlab/callback");
        r.add("app.admin.gitlab.allowed-users", () -> "TeamOne,@teamtwo");
    }

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private final HttpClient http = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER)
            .connectTimeout(Duration.ofSeconds(5)).build();

    private HttpResponse<String> get(String path, String cookie) throws Exception {
        // 관리자 콘솔처럼 콘솔 헤더를 붙인다 (콘솔 세션 쿠키는 이 헤더가 있을 때만 읽힌다)
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).GET()
                .header("X-Seoulisland-Console", "admin");
        if (cookie != null) {
            b.header("Cookie", cookie);
        }
        return http.send(b.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> getGame(String path, String cookie) throws Exception {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).GET();
        if (cookie != null) {
            b.header("Cookie", cookie);
        }
        return http.send(b.build(), HttpResponse.BodyHandlers.ofString());
    }

    private static String cookie(HttpResponse<?> res, String fallback) {
        return res.headers().firstValue("Set-Cookie").map(c -> c.split(";", 2)[0]).orElse(fallback);
    }

    /** start → GitLab 로 보냄 → callback. 마지막 응답과 쓴 쿠키 */
    private record Login(HttpResponse<String> callback, String cookie) {}

    private Login login(String username, boolean tamper) throws Exception {
        USER.set(username);
        HttpResponse<String> start = get("/api/v1/admin/auth/gitlab/start", null);
        assertThat(start.statusCode()).isEqualTo(302);
        String location = start.headers().firstValue("Location").orElseThrow();
        assertThat(location).startsWith("http://127.0.0.1:" + FAKE.getAddress().getPort() + "/oauth/authorize?client_id=test-app")
                .contains("scope=read_user").contains("redirect_uri=https%3A%2F%2Fadmin.test%2Fapi%2Fv1%2Fadmin%2Fauth%2Fgitlab%2Fcallback");
        Matcher m = Pattern.compile("state=([0-9a-f]+)").matcher(location);
        assertThat(m.find()).isTrue();
        String cookie = cookie(start, null);
        String state = tamper ? "0000" : m.group(1);
        HttpResponse<String> cb = get("/api/v1/admin/auth/gitlab/callback?code=abc&state=" + state, cookie);
        return new Login(cb, cookie(cb, cookie));
    }

    @Test
    @DisplayName("설정이 있으면 GitLab 로그인이 켜졌다고 알려 준다 (로그인 없이)")
    void 설정() throws Exception {
        HttpResponse<String> res = get("/api/v1/admin/auth/config", null);
        assertThat(res.statusCode()).isEqualTo(200);
        assertThat(res.body()).contains("\"gitlab\":true");
    }

    @Test
    @DisplayName("게임 OAuth 설정이 없으면 활성화된 관리자 GitLab 앱으로 일반 회원 로그인을 이어 간다")
    void gameLoginFallsBackToAdminOAuthApplication() throws Exception {
        HttpResponse<String> config = getGame("/api/v1/auth/gitlab/config", null);
        assertThat(config.statusCode()).isEqualTo(200);
        assertThat(config.body()).contains("\"enabled\":true");

        HttpResponse<String> gameStart = getGame("/api/v1/auth/gitlab/start", null);
        assertThat(gameStart.statusCode()).isEqualTo(302);
        assertThat(gameStart.headers().firstValue("Location").orElseThrow())
                .isEqualTo("/api/v1/admin/auth/gitlab/start?target=game");

        USER.set("gameplayer");
        HttpResponse<String> oauthStart = get("/api/v1/admin/auth/gitlab/start?target=game", null);
        String location = oauthStart.headers().firstValue("Location").orElseThrow();
        Matcher matcher = Pattern.compile("state=([0-9a-f]+)").matcher(location);
        assertThat(matcher.find()).isTrue();
        String consoleCookie = cookie(oauthStart, null);

        HttpResponse<String> callback = get(
                "/api/v1/admin/auth/gitlab/callback?code=abc&state=" + matcher.group(1), consoleCookie);
        assertThat(callback.statusCode()).isEqualTo(302);
        assertThat(callback.headers().firstValue("Location").orElseThrow()).isEqualTo("/");
        String gameCookie = callback.headers().allValues("Set-Cookie").stream()
                .map(value -> value.split(";", 2)[0])
                .filter(value -> value.startsWith("SEOULISLAND_SESSION="))
                .findFirst().orElseThrow();

        HttpResponse<String> me = getGame("/api/v1/me", gameCookie);
        assertThat(me.statusCode()).isEqualTo(200);
        assertThat(me.body()).contains("gameplay");
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM auth_identities WHERE provider='GITLAB' AND provider_subject='gameplayer'",
                Integer.class)).isEqualTo(1);
    }

    @Test
    @DisplayName("허용 목록의 GitLab 사용자는 관리자 세션을 받고, 다시 로그인해도 같은 운영자 계정이다")
    void 허용된_사용자() throws Exception {
        Login first = login("teamone", false);
        assertThat(first.callback().statusCode()).isEqualTo(302);
        assertThat(first.callback().headers().firstValue("Location").orElseThrow()).contains("/admin/");
        assertThat(LAST_TOKEN_FORM.get()).contains("code=abc").contains("client_secret=test-secret").contains("grant_type=authorization_code");
        assertThat(get("/api/v1/admin/audit?limit=1", first.cookie()).statusCode()).isEqualTo(200);
        assertThat(first.cookie()).startsWith("SEOULISLAND_ADMIN_SESSION=");
        assertFilled("teamone");
        // 게임 쪽 요청(헤더 없음)에는 콘솔 로그인이 안 따라간다
        HttpResponse<String> game = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/me"))
                .header("Cookie", first.cookie()).GET().build(), HttpResponse.BodyHandlers.ofString());
        assertThat(game.statusCode()).isEqualTo(401);

        Login again = login("TEAMONE", false);
        assertThat(get("/api/v1/admin/audit?limit=1", again.cookie()).statusCode()).isEqualTo(200);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM auth_identities WHERE provider = 'GITLAB' AND provider_subject = 'teamone'",
                Long.class)).isEqualTo(1);
        assertFilled("teamone"); // 다시 로그인해도 F1 차 · 보상이 늘지 않는다
        assertThat(jdbc.queryForObject("""
                SELECT p.nickname FROM players p JOIN auth_identities ai ON ai.account_id = p.account_id
                 WHERE ai.provider = 'GITLAB' AND ai.provider_subject = 'teamone'
                """, String.class)).isEqualTo("운영-teamone");
    }

    /** 관리자 로그인 = 다 깬 상태: 메인 스토리 완료 · 레이싱 경험치 5단계 · 탈 수 있는 다이아 F1 차 한 대 · 승급 보상 냥 없음 */
    private void assertFilled(String subject) {
        String player = jdbc.queryForObject("""
                SELECT p.id::text FROM players p JOIN auth_identities ai ON ai.account_id = p.account_id
                 WHERE ai.provider = 'GITLAB' AND ai.provider_subject = ?
                """, String.class, subject);
        assertThat(jdbc.queryForObject("SELECT status || ':' || current_chapter FROM main_story_progress WHERE player_id = ?::uuid",
                String.class, player)).isEqualTo("COMPLETED:6");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM main_story_completion_acknowledgements WHERE player_id = ?::uuid",
                Long.class, player)).isEqualTo(6);
        assertThat(jdbc.queryForObject("SELECT xp FROM racing_xp WHERE player_id = ?::uuid", Integer.class, player)).isGreaterThanOrEqualTo(200);
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM racing_reward_vehicles rv
                  JOIN vehicle_instances vi ON vi.owned_asset_id = rv.owned_asset_id
                  JOIN owned_assets a ON a.id = rv.owned_asset_id
                 WHERE rv.player_id = ?::uuid AND vi.model_code = 'racing-f1'
                   AND a.owner_player_id = rv.player_id AND a.lifecycle_status = 'ACTIVE'
                """, Long.class, player)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM racing_rewards WHERE player_id = ?::uuid AND code LIKE 'promo:diamond:title:%'",
                Long.class, player)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT COALESCE(sum(coins), 0) FROM racing_rewards WHERE player_id = ?::uuid",
                Long.class, player)).isZero();
    }

    @Test
    @DisplayName("허용 목록에 없으면 세션을 만들지 않는다")
    void 허용되지_않은_사용자() throws Exception {
        Login denied = login("stranger", false);
        assertThat(denied.callback().headers().firstValue("Location").orElseThrow()).contains("error=not_allowed");
        assertThat(get("/api/v1/admin/audit?limit=1", denied.cookie()).statusCode()).isIn(401, 403);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM auth_identities WHERE provider_subject = 'stranger'", Long.class)).isZero();
    }

    @Test
    @DisplayName("state 가 다르면(다른 사이트가 보낸 콜백) 거절한다")
    void 잘못된_state() throws Exception {
        Login forged = login("teamtwo", true);
        assertThat(forged.callback().headers().firstValue("Location").orElseThrow()).contains("error=bad_state");
        assertThat(get("/api/v1/admin/audit?limit=1", forged.cookie()).statusCode()).isIn(401, 403);
    }

    @Test
    @DisplayName("GitLab 로그인이 켜지면 게임 계정에 ADMIN 을 줘도 관리자 화면에 못 들어온다")
    void 게임계정_관리자_차단() {
        AdminFixtures.Who gameAdmin = new AdminFixtures(new ApiClient(port), jdbc).admin();
        assertThat(new ApiClient(port).send("GET", "/api/v1/admin/audit?limit=1", null, gameAdmin.cookie()).status()).isEqualTo(403);
    }

    @Test
    @DisplayName("GitLab 관리자는 기존 게임 관리자를 차량 복사 대상으로 볼 수 있지만 기존 관리자는 콘솔에 못 들어온다")
    void 기존_관리자_차량_복사_대상() throws Exception {
        AdminFixtures.Who legacyAdmin = new AdminFixtures(new ApiClient(port), jdbc).admin();
        Login gitlabAdmin = login("teamone", false);

        HttpResponse<String> recipients = get("/api/v1/admin/drawn-vehicles/recipients", gitlabAdmin.cookie());
        assertThat(recipients.statusCode()).isEqualTo(200);
        assertThat(recipients.body()).contains(legacyAdmin.playerId().toString());
        assertThat(new ApiClient(port).send("GET", "/api/v1/admin/drawn-vehicles/recipients", null,
                legacyAdmin.cookie()).status()).isEqualTo(403);
    }
}
