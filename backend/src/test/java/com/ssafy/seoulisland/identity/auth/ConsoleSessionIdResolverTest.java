package com.ssafy.seoulisland.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.session.web.http.DefaultCookieSerializer;

/** 게임 · 관리자 콘솔 세션 쿠키 나누기 */
class ConsoleSessionIdResolverTest {

    private final ConsoleSessionIdResolver resolver = new ConsoleSessionIdResolver(serializer("GAME"), serializer("CONSOLE"));

    private static DefaultCookieSerializer serializer(String name) {
        DefaultCookieSerializer s = new DefaultCookieSerializer();
        s.setCookieName(name);
        s.setUseBase64Encoding(false);
        return s;
    }

    private static MockHttpServletRequest request(String uri, boolean console) {
        MockHttpServletRequest r = new MockHttpServletRequest("GET", uri);
        r.setCookies(new Cookie("GAME", "g1"), new Cookie("CONSOLE", "c1"));
        if (console) {
            r.addHeader(ConsoleSessionIdResolver.HEADER, "admin");
        }
        return r;
    }

    @Test
    void 콘솔_헤더가_있으면_콘솔_쿠키() {
        assertThat(resolver.resolveSessionIds(request("/api/v1/admin/players", true))).containsExactly("c1");
        assertThat(resolver.resolveSessionIds(request("/api/v1/auth/login", true))).containsExactly("c1");
    }

    @Test
    void 헤더가_없으면_관리자_경로라도_게임_쿠키() {
        // 게임 화면 안의 디자인 검수는 게임 로그인으로
        assertThat(resolver.resolveSessionIds(request("/api/v1/admin/design-versions", false))).containsExactly("g1");
        assertThat(resolver.resolveSessionIds(request("/api/v1/me", false))).containsExactly("g1");
    }

    @Test
    void GitLab_로그인_왕복은_헤더_없이도_콘솔_쿠키() {
        MockHttpServletRequest callback = request("/api/v1/admin/auth/gitlab/callback", false);
        assertThat(resolver.resolveSessionIds(callback)).containsExactly("c1");
        MockHttpServletResponse res = new MockHttpServletResponse();
        resolver.setSessionId(callback, res, "c2");
        assertThat(res.getCookie("CONSOLE").getValue()).isEqualTo("c2");
        assertThat(res.getCookie("GAME")).isNull();
    }
}
