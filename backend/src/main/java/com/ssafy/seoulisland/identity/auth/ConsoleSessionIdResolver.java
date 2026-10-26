package com.ssafy.seoulisland.identity.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import org.springframework.session.web.http.CookieHttpSessionIdResolver;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.session.web.http.HttpSessionIdResolver;

/**
 * 게임과 관리자 콘솔의 로그인을 나눈다. 쿠키가 둘이다.
 *
 * <ul>
 *   <li>{@code SEOULISLAND_SESSION} — 게임</li>
 *   <li>{@code SEOULISLAND_ADMIN_SESSION} — 관리자 콘솔. 콘솔이 보내는 요청({@code X-Seoulisland-Console: admin})과
 *       GitLab 로그인 왕복({@code /api/v1/admin/auth/**}, 브라우저 이동이라 헤더가 없다)만 이 쿠키를 쓴다.</li>
 * </ul>
 *
 * <p>그래서 관리자로 로그인해도 같은 브라우저의 게임 로그인은 그대로고, 반대도 같다.
 * 게임 화면 안의 관리자 기능(디자인 검수 등 {@code /api/v1/admin/**})은 헤더가 없으니 게임 로그인으로 돈다.
 */
public class ConsoleSessionIdResolver implements HttpSessionIdResolver {

    public static final String HEADER = "X-Seoulisland-Console";
    private static final String GITLAB_LOGIN = "/api/v1/admin/auth/";

    private final CookieHttpSessionIdResolver game = new CookieHttpSessionIdResolver();
    private final CookieHttpSessionIdResolver console = new CookieHttpSessionIdResolver();

    public ConsoleSessionIdResolver(CookieSerializer gameCookie, CookieSerializer consoleCookie) {
        game.setCookieSerializer(gameCookie);
        console.setCookieSerializer(consoleCookie);
    }

    static boolean isConsole(HttpServletRequest request) {
        return "admin".equals(request.getHeader(HEADER)) || request.getRequestURI().startsWith(GITLAB_LOGIN);
    }

    private HttpSessionIdResolver pick(HttpServletRequest request) {
        return isConsole(request) ? console : game;
    }

    @Override
    public List<String> resolveSessionIds(HttpServletRequest request) {
        return pick(request).resolveSessionIds(request);
    }

    @Override
    public void setSessionId(HttpServletRequest request, HttpServletResponse response, String sessionId) {
        pick(request).setSessionId(request, response, sessionId);
    }

    @Override
    public void expireSession(HttpServletRequest request, HttpServletResponse response) {
        pick(request).expireSession(request, response);
    }
}
