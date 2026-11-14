package com.ssafy.seoulisland.ops.role;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import jakarta.servlet.FilterChain;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/** APP_ROLES 해석 · 경로 소유 역할 · 잘못된 노드 거절 (1번 작업 3 · 6단계) */
class AppRolesTest {

    @Test
    @DisplayName("값이 없으면 통합 모드 — 모든 역할 (즉시 롤백)")
    void 빈값은_통합모드() {
        for (String raw : new String[] {null, "", "   ", ","}) {
            AppRoles r = AppRoles.parse(raw);
            assertThat(r.isAll()).isTrue();
            assertThat(r.label()).isEqualTo("all");
            for (AppRole role : AppRole.values()) assertThat(r.has(role)).isTrue();
        }
    }

    @Test
    @DisplayName("한 역할 · 여러 역할 · 구분자 · 대소문자")
    void 역할_해석() {
        AppRoles arena = AppRoles.parse("arena");
        assertThat(arena.has(AppRole.ARENA)).isTrue();
        assertThat(arena.has(AppRole.MAIN)).isFalse();
        assertThat(arena.has(AppRole.RACING)).isFalse();
        assertThat(arena.isAll()).isFalse();
        assertThat(arena.label()).isEqualTo("arena");

        AppRoles two = AppRoles.parse(" Arena | RACING ");
        assertThat(two.roles()).containsExactlyInAnyOrder(AppRole.ARENA, AppRole.RACING);
        assertThat(two.label()).isEqualTo("arena,racing");

        assertThat(AppRoles.parse("main,arena,racing").isAll()).isTrue();
    }

    @Test
    @DisplayName("모르는 역할은 시작을 막는다 (오타로 전부 꺼지지 않게)")
    void 모르는_역할() {
        assertThatThrownBy(() -> AppRoles.parse("arena,soccer")).isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("soccer");
    }

    @Test
    @DisplayName("경로 → 소유 역할: REST · 예전 소켓 · 색 고정 소켓")
    void 경로_소유역할() {
        assertThat(RoleRouteFilter.ownerOf("/api/v1/soccer/rooms")).isEqualTo(AppRole.ARENA);
        assertThat(RoleRouteFilter.ownerOf("/api/v1/survival/battle/quick")).isEqualTo(AppRole.ARENA);
        assertThat(RoleRouteFilter.ownerOf("/api/v1/duckboat/rooms/1/join")).isEqualTo(AppRole.ARENA);
        assertThat(RoleRouteFilter.ownerOf("/ws/battle/abc")).isEqualTo(AppRole.ARENA);
        assertThat(RoleRouteFilter.ownerOf("/ws/blue/soccer/abc")).isEqualTo(AppRole.ARENA);
        assertThat(RoleRouteFilter.ownerOf("/ws/green/survival/abc")).isEqualTo(AppRole.ARENA);

        assertThat(RoleRouteFilter.ownerOf("/api/v1/kart-rooms")).isEqualTo(AppRole.RACING);
        assertThat(RoleRouteFilter.ownerOf("/api/v1/racing/rooms/x/join")).isEqualTo(AppRole.RACING);
        assertThat(RoleRouteFilter.ownerOf("/ws/kart-race/abc")).isEqualTo(AppRole.RACING);
        assertThat(RoleRouteFilter.ownerOf("/ws/blue/racing/abc")).isEqualTo(AppRole.RACING);

        // 레이싱 리그 · F1 · 개인 카트 기록은 DB 일이라 main
        assertThat(RoleRouteFilter.ownerOf("/api/v1/racing/league")).isEqualTo(AppRole.MAIN);
        assertThat(RoleRouteFilter.ownerOf("/api/v1/racing/roomsx")).isEqualTo(AppRole.MAIN);
        assertThat(RoleRouteFilter.ownerOf("/api/v1/soccerx")).isEqualTo(AppRole.MAIN);
        assertThat(RoleRouteFilter.ownerOf("/api/v1/wallet")).isEqualTo(AppRole.MAIN);
        assertThat(RoleRouteFilter.ownerOf("/ws/island")).isEqualTo(AppRole.MAIN);
        // 계단 이어달리기 방은 섬 서버(main) — nginx 의 기존 /api/ · /ws/ 그대로 (StairsRelayService)
        assertThat(RoleRouteFilter.ownerOf("/api/v1/stairs/quick")).isEqualTo(AppRole.MAIN);
        assertThat(RoleRouteFilter.ownerOf("/ws/blue/stairs/abc")).isEqualTo(AppRole.MAIN);

        // 노드마다 각자 처리
        assertThat(RoleRouteFilter.ownerOf("/api/internal/v1/drain")).isNull();
        assertThat(RoleRouteFilter.ownerOf("/actuator/health")).isNull();
    }

    @Test
    @DisplayName("맡지 않은 역할 경로는 421 + 올바른 역할, 맡은 경로 · 통합 모드는 통과")
    void 잘못된_노드() throws Exception {
        assertThat(run(AppRoles.parse("main"), "/api/v1/soccer/rooms").getStatus()).isEqualTo(421);
        MockHttpServletResponse res = run(AppRoles.parse("arena"), "/api/v1/kart-rooms");
        assertThat(res.getStatus()).isEqualTo(421);
        assertThat(res.getHeader(RoleRouteFilter.OWNER_HEADER)).isEqualTo("racing");
        assertThat(res.getContentAsString()).contains("WRONG_NODE");
        assertThat(run(AppRoles.parse("racing"), "/ws/island").getStatus()).isEqualTo(421);

        assertPassed(AppRoles.parse("arena"), "/api/v1/soccer/rooms");
        assertPassed(AppRoles.parse("arena"), "/api/internal/v1/drain");
        assertPassed(AppRoles.ALL, "/api/v1/kart-rooms");
        assertPassed(AppRoles.parse("main"), "/api/v1/wallet");
    }

    private static MockHttpServletResponse run(AppRoles roles, String path) throws Exception {
        MockHttpServletResponse res = new MockHttpServletResponse();
        new RoleRouteFilter(roles).doFilter(new MockHttpServletRequest("GET", path), res, (rq, rs) -> { });
        return res;
    }

    private static void assertPassed(AppRoles roles, String path) throws Exception {
        AtomicBoolean passed = new AtomicBoolean();
        FilterChain chain = (rq, rs) -> passed.set(true);
        new RoleRouteFilter(roles).doFilter(new MockHttpServletRequest("GET", path), new MockHttpServletResponse(), chain);
        assertThat(passed).as(path).isTrue();
    }
}
