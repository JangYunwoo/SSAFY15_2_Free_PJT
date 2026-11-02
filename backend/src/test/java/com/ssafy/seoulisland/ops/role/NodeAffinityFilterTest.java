package com.ssafy.seoulisland.ops.role;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/** 새로고침 · 재접속이 방 소유 색으로 가게 하는 쿠키 (1번 작업 필수: 방 소유자 조회와 재접속 라우팅) */
class NodeAffinityFilterTest {

    static MockHttpServletResponse run(NodeAffinityFilter f, String path, AtomicBoolean passed) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("GET", path);
        req.addHeader("X-Forwarded-Proto", "https");
        MockHttpServletResponse res = new MockHttpServletResponse();
        f.doFilter(req, res, (rq, rs) -> passed.set(true));
        return res;
    }

    @Test
    @DisplayName("arena 노드 게임방 REST 응답에 이 색 쿠키, main 경로에는 없음")
    void arena() throws Exception {
        NodeAffinityFilter f = new NodeAffinityFilter(AppRoles.parse("arena"), "Blue");
        AtomicBoolean passed = new AtomicBoolean();
        String cookie = run(f, "/api/v1/survival/battle/me", passed).getHeader("Set-Cookie");
        assertThat(passed).isTrue();
        assertThat(cookie).startsWith("si_arena=blue;").contains("Path=/", "Max-Age=3600", "HttpOnly", "SameSite=Lax", "Secure");
        assertThat(run(f, "/api/v1/wallet", new AtomicBoolean()).getHeader("Set-Cookie")).isNull();
        assertThat(run(f, "/api/v1/kart-rooms", new AtomicBoolean()).getHeader("Set-Cookie")).isNull(); // 맡지 않은 역할
    }

    @Test
    @DisplayName("racing 노드는 si_racing, 통합 모드는 si_rooms, 색이 없으면 쿠키 없음")
    void racing_통합_색없음() throws Exception {
        assertThat(run(new NodeAffinityFilter(AppRoles.parse("racing"), "green"), "/api/v1/racing/rooms/x/join",
                new AtomicBoolean()).getHeader("Set-Cookie")).startsWith("si_racing=green;");
        assertThat(run(new NodeAffinityFilter(AppRoles.ALL, "green"), "/api/v1/soccer/rooms", new AtomicBoolean())
                .getHeader("Set-Cookie")).startsWith("si_rooms=green;");
        AtomicBoolean passed = new AtomicBoolean();
        assertThat(run(new NodeAffinityFilter(AppRoles.ALL, ""), "/api/v1/soccer/rooms", passed).getHeader("Set-Cookie")).isNull();
        assertThat(passed).isTrue();
        assertThat(run(new NodeAffinityFilter(AppRoles.ALL, "purple"), "/api/v1/soccer/rooms", new AtomicBoolean())
                .getHeader("Set-Cookie")).isNull();
    }
}
