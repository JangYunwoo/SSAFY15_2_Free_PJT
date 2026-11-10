package com.ssafy.seoulisland.identity.auth;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import com.ssafy.seoulisland.admin.GitLabProperties;

/** 일반 회원용 GitLab OAuth authorization-code 로그인. */
@RestController
@EnableConfigurationProperties(GameGitLabProperties.class)
public class GameGitLabLoginController {
    private static final Logger log = LoggerFactory.getLogger(GameGitLabLoginController.class);
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String STATE = "game.gitlab.state";

    private final GameGitLabProperties gitlab;
    private final GitLabProperties adminGitlab;
    private final GitLabAccountService accounts;
    private final AuthService auth;
    private final JsonMapper json;
    private final SessionAudit sessionAudit;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final HttpSessionSecurityContextRepository contexts = new HttpSessionSecurityContextRepository();

    public GameGitLabLoginController(GameGitLabProperties gitlab, GitLabProperties adminGitlab,
            GitLabAccountService accounts,
            AuthService auth, JsonMapper json, SessionAudit sessionAudit) {
        this.gitlab = gitlab;
        this.adminGitlab = adminGitlab;
        this.accounts = accounts;
        this.auth = auth;
        this.json = json;
        this.sessionAudit = sessionAudit;
    }

    @GetMapping("/api/v1/auth/gitlab/config")
    public Map<String, Boolean> config() {
        return Map.of("enabled", gitlab.enabled() || adminGitlab.enabled());
    }

    @GetMapping("/api/v1/auth/gitlab/start")
    public void start(HttpServletRequest request, HttpServletResponse response) throws IOException {
        if (!gitlab.enabled()) {
            if (adminGitlab.enabled()) {
                redirect(response, "/api/v1/admin/auth/gitlab/start?target=game");
            } else {
                redirect(response, "/?error=gitlab_off");
            }
            return;
        }
        byte[] bytes = new byte[24];
        RANDOM.nextBytes(bytes);
        String state = HexFormat.of().formatHex(bytes);
        request.getSession(true).setAttribute(STATE, state);
        redirect(response, gitlab.baseUrl() + "/oauth/authorize?client_id=" + enc(gitlab.clientId())
                + "&redirect_uri=" + enc(gitlab.redirectUri()) + "&response_type=code&scope=read_user&state=" + state);
    }

    @GetMapping("/api/v1/auth/gitlab/callback")
    public void callback(@RequestParam(required = false) String code, @RequestParam(required = false) String state,
            HttpServletRequest request, HttpServletResponse response) throws IOException {
        HttpSession session = request.getSession(false);
        Object expected = session == null ? null : session.getAttribute(STATE);
        if (session != null) session.removeAttribute(STATE);
        if (!gitlab.enabled() || code == null || state == null || !state.equals(expected)) {
            redirect(response, "/?error=gitlab_state");
            return;
        }
        try {
            PlayerPrincipal principal = accounts.signIn(fetchUsername(code));
            request.changeSessionId();
            var context = SecurityContextHolder.createEmptyContext();
            context.setAuthentication(auth.authenticationFor(principal));
            SecurityContextHolder.setContext(context);
            contexts.saveContext(context, request, response);
            sessionAudit.created(request.getSession(false), principal, SessionAudit.Reason.GITLAB_LOGIN);
            redirect(response, "/");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            redirect(response, "/?error=gitlab_failed");
        } catch (RuntimeException | IOException e) {
            log.warn("event=game_gitlab_login_failed error={}", e.getClass().getSimpleName());
            redirect(response, "/?error=gitlab_failed");
        }
    }

    private String fetchUsername(String code) throws IOException, InterruptedException {
        String form = "client_id=" + enc(gitlab.clientId()) + "&client_secret=" + enc(gitlab.clientSecret())
                + "&code=" + enc(code) + "&grant_type=authorization_code&redirect_uri=" + enc(gitlab.redirectUri());
        HttpResponse<String> token = http.send(HttpRequest.newBuilder(URI.create(gitlab.baseUrl() + "/oauth/token"))
                .timeout(Duration.ofSeconds(10)).header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form)).build(), HttpResponse.BodyHandlers.ofString());
        if (token.statusCode() != 200) throw new IllegalStateException("token " + token.statusCode());
        String accessToken = json.readTree(token.body()).path("access_token").asString();
        if (accessToken == null || accessToken.isBlank()) throw new IllegalStateException("no access token");
        HttpResponse<String> user = http.send(HttpRequest.newBuilder(URI.create(gitlab.baseUrl() + "/api/v4/user"))
                .timeout(Duration.ofSeconds(10)).header("Authorization", "Bearer " + accessToken).GET().build(),
                HttpResponse.BodyHandlers.ofString());
        if (user.statusCode() != 200) throw new IllegalStateException("user " + user.statusCode());
        JsonNode me = json.readTree(user.body());
        if (!"active".equals(me.path("state").asString("active"))) throw new IllegalStateException("inactive user");
        String username = me.path("username").asString();
        if (username == null || !username.matches("[A-Za-z0-9._-]{1,255}")) throw new IllegalStateException("invalid user");
        return username;
    }

    private static void redirect(HttpServletResponse response, String location) {
        response.setStatus(302);
        response.setHeader("Location", location);
    }

    private static String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }
}
