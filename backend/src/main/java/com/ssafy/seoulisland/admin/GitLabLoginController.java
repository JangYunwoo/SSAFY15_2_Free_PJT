package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.identity.auth.AuthService;
import com.ssafy.seoulisland.identity.auth.GitLabAccountService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.identity.auth.SessionAudit;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 관리자 GitLab 로그인 (OAuth 2.0 authorization code). 로그인 없이 부를 수 있는 세 경로:
 *
 * <pre>
 * GET /api/v1/admin/auth/config            {gitlab: true|false} — 관리자 화면이 로그인 방식을 고른다
 * GET /api/v1/admin/auth/gitlab/start      → GitLab 로그인 화면으로 (state 를 세션에 둠)
 * GET /api/v1/admin/auth/gitlab/callback   GitLab 이 code 를 들고 돌아옴 → 허용 목록이면 관리자 세션 → /admin/
 * </pre>
 *
 * <p>GitLab 이 알려 준 아이디가 허용 목록(app.admin.gitlab.allowed-users)에 없으면 세션을 만들지 않는다.
 * Secret 과 access token 은 로그에 남기지 않는다. 경로가 /api/ 아래인 이유: 운영 nginx 가 /api/ 만 백엔드로 넘긴다.
 */
@RestController
public class GitLabLoginController {

    private static final Logger log = LoggerFactory.getLogger(GitLabLoginController.class);
    static final String STATE = "admin.gitlab.state";
    static final String TARGET = "admin.gitlab.target";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final GitLabProperties gitlab;
    private final GitLabAdminAccounts accounts;
    private final GitLabAccountService gameAccounts;
    private final AdminProgressFill progressFill;
    private final AuthService auth;
    private final JsonMapper json;
    private final Environment environment;
    private final SessionAudit sessionAudit;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final SecurityContextRepository contexts = new HttpSessionSecurityContextRepository();

    public GitLabLoginController(GitLabProperties gitlab, GitLabAdminAccounts accounts,
            GitLabAccountService gameAccounts, AdminProgressFill progressFill, AuthService auth, JsonMapper json,
            Environment environment, SessionAudit sessionAudit) {
        this.gitlab = gitlab;
        this.accounts = accounts;
        this.gameAccounts = gameAccounts;
        this.progressFill = progressFill;
        this.auth = auth;
        this.json = json;
        this.environment = environment;
        this.sessionAudit = sessionAudit;
    }

    @GetMapping("/api/v1/admin/auth/config")
    public Map<String, Object> config() {
        return Map.of("gitlab", gitlab.enabled());
    }

    @GetMapping("/api/v1/admin/auth/gitlab/start")
    public void start(@RequestParam(required = false) String target,
            HttpServletRequest request, HttpServletResponse response) throws IOException {
        if (!gitlab.enabled()) {
            redirect(response, "/admin/?error=gitlab_off");
            return;
        }
        byte[] bytes = new byte[24];
        RANDOM.nextBytes(bytes);
        String state = HexFormat.of().formatHex(bytes);
        request.getSession(true).setAttribute(STATE, state);
        if ("game".equals(target)) {
            request.getSession().setAttribute(TARGET, "game");
        } else {
            request.getSession().removeAttribute(TARGET);
        }
        response.sendRedirect(gitlab.baseUrl() + "/oauth/authorize?client_id=" + enc(gitlab.clientId())
                + "&redirect_uri=" + enc(gitlab.redirectUri()) + "&response_type=code&scope=read_user&state=" + state);
    }

    @GetMapping("/api/v1/admin/auth/gitlab/callback")
    public void callback(@RequestParam(required = false) String code, @RequestParam(required = false) String state,
                         HttpServletRequest request, HttpServletResponse response) throws IOException {
        HttpSession session = request.getSession(false);
        Object expected = session == null ? null : session.getAttribute(STATE);
        boolean gameLogin = session != null && "game".equals(session.getAttribute(TARGET));
        if (session != null) {
            session.removeAttribute(STATE);
            session.removeAttribute(TARGET);
        }
        if (!gitlab.enabled() || code == null || state == null || !state.equals(expected)) {
            redirect(response, "/admin/?error=bad_state");
            return;
        }
        String username;
        try {
            username = fetchUsername(code);
        } catch (IOException | InterruptedException | RuntimeException e) {
            if (e instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            log.warn("event=gitlab_login_failed error={}", e.getClass().getSimpleName());
            redirect(response, "/admin/?error=gitlab_failed");
            return;
        }
        if (!gameLogin && !gitlab.allows(username)) {
            log.warn("event=gitlab_login_denied user={}", username);
            redirect(response, "/admin/?error=not_allowed");
            return;
        }
        PlayerPrincipal principal = gameLogin ? gameAccounts.signIn(username) : accounts.signIn(username);
        progressFill.afterLogin(principal.playerId()); // 관리자면 미션 · F1 · 경험치를 다 깬 상태로
        Authentication authentication = auth.authenticationFor(principal);
        request.changeSessionId(); // 로그인 전 세션 id 를 그대로 쓰지 않게
        SecurityContext context = SecurityContextHolder.getContextHolderStrategy().createEmptyContext();
        context.setAuthentication(authentication);
        SecurityContextHolder.getContextHolderStrategy().setContext(context);
        contexts.saveContext(context, request, response);
        sessionAudit.created(request.getSession(false), principal, SessionAudit.Reason.GITLAB_LOGIN);
        if (gameLogin) {
            String gameSession = Base64.getEncoder().encodeToString(
                    request.getSession(false).getId().getBytes(StandardCharsets.UTF_8));
            Cookie cookie = new Cookie("SEOULISLAND_SESSION", gameSession);
            cookie.setHttpOnly(true);
            cookie.setSecure(!environment.acceptsProfiles(Profiles.of("local", "test")));
            cookie.setPath("/");
            cookie.setMaxAge((int) Duration.ofDays(7).toSeconds());
            cookie.setAttribute("SameSite", "Lax");
            response.addCookie(cookie);
            log.info("event=game_gitlab_login user={}", username);
            redirect(response, "/");
            return;
        }
        log.info("event=gitlab_login user={}", username);
        redirect(response, "/admin/");
    }

    /** code → access token → GitLab 사용자 아이디 */
    private String fetchUsername(String code) throws IOException, InterruptedException {
        String form = "client_id=" + enc(gitlab.clientId()) + "&client_secret=" + enc(gitlab.clientSecret())
                + "&code=" + enc(code) + "&grant_type=authorization_code&redirect_uri=" + enc(gitlab.redirectUri());
        HttpResponse<String> token = http.send(HttpRequest.newBuilder(URI.create(gitlab.baseUrl() + "/oauth/token"))
                .timeout(Duration.ofSeconds(10)).header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form)).build(), HttpResponse.BodyHandlers.ofString());
        if (token.statusCode() != 200) {
            throw new IllegalStateException("token " + token.statusCode());
        }
        String accessToken = json.readTree(token.body()).path("access_token").asString();
        if (accessToken == null || accessToken.isBlank()) {
            throw new IllegalStateException("no access token");
        }
        HttpResponse<String> user = http.send(HttpRequest.newBuilder(URI.create(gitlab.baseUrl() + "/api/v4/user"))
                .timeout(Duration.ofSeconds(10)).header("Authorization", "Bearer " + accessToken).GET().build(),
                HttpResponse.BodyHandlers.ofString());
        if (user.statusCode() != 200) {
            throw new IllegalStateException("user " + user.statusCode());
        }
        JsonNode me = json.readTree(user.body());
        if (!"active".equals(me.path("state").asString("active"))) {
            throw new IllegalStateException("inactive user");
        }
        return me.path("username").asString();
    }

    /** 상대 경로 그대로 (프록시 뒤에서 내부 주소로 바뀌지 않게) */
    private static void redirect(HttpServletResponse response, String location) {
        response.setStatus(302);
        response.setHeader("Location", location);
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }
}
