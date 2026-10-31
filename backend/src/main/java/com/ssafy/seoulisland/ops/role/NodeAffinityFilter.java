package com.ssafy.seoulisland.ops.role;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Locale;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 배포 drain 중 새로고침해도 원래 방 노드로 (1번 작업 6 · 7단계 "재접속과 blue/green 전환 중 소유 노드 유지").
 *
 * <p>게임방 소켓은 입장 응답의 색 고정 주소로 다시 붙지만, 새로고침하면 REST {@code /api/v1/<게임>/me} 부터 부른다. 그 요청이
 * 기본 upstream(이미 새 색)으로 가면 옛 색에서 돌던 방을 모른다. 그래서 게임방 REST 응답마다 "이 응답을 준 색" 쿠키
 * ({@code si_arena} · {@code si_racing} · 통합 모드는 {@code si_rooms}) 를 붙인다. nginx 는 쿠키 색 컨테이너로 먼저 보내고,
 * 그 컨테이너가 꺼졌거나 drain 중이라 새 방을 503 으로 거절하면 다른 색(backup)으로 넘긴다
 * ({@code deploy/nginx/seoulisland-roles.conf.sample}). 다른 색이 응답하면 쿠키도 그 색으로 바뀐다.
 *
 * <p>색({@code APP_INSTANCE_COLOR})이 없으면 아무것도 안 한다. 쿠키에는 색 이름만 있다 (HttpOnly · SameSite=Lax · 1시간).
 */
public class NodeAffinityFilter extends OncePerRequestFilter {

    public static final int MAX_AGE_SECONDS = 3600;

    private final AppRoles roles;
    private final String color;

    public NodeAffinityFilter(AppRoles roles, String color) {
        this.roles = roles;
        String c = color == null ? "" : color.strip().toLowerCase(Locale.ROOT);
        this.color = c.equals("blue") || c.equals("green") ? c : "";
    }

    /** 이 경로 응답에 붙일 쿠키 이름. 게임방 REST 가 아니면 null */
    String cookieName(String path) {
        if (!path.startsWith("/api/")) return null;
        AppRole owner = RoleRouteFilter.ownerOf(path);
        if (owner == null || owner == AppRole.MAIN || !roles.has(owner)) return null;
        return roles.isAll() ? "si_rooms" : "si_" + owner.id();
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return color.isEmpty();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String name = cookieName(req.getRequestURI().substring(req.getContextPath().length()));
        if (name != null) {
            boolean secure = req.isSecure() || "https".equalsIgnoreCase(req.getHeader("X-Forwarded-Proto"));
            res.addHeader("Set-Cookie", name + "=" + color + "; Path=/; Max-Age=" + MAX_AGE_SECONDS
                    + "; HttpOnly; SameSite=Lax" + (secure ? "; Secure" : ""));
        }
        chain.doFilter(req, res);
    }
}
