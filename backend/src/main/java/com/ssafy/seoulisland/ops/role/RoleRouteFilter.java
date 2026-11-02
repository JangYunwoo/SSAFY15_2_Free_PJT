package com.ssafy.seoulisland.ops.role;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.regex.Pattern;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 잘못된 노드에 온 요청을 안전하게 거절한다 (1번 작업 6단계).
 *
 * <p>nginx 가 경로로 노드를 고르지만, 설정이 틀렸거나 직접 포트로 들어온 요청이 이 노드가 맡지 않은 게임방을 만들면
 * "방 하나 = 프로세스 하나" 가 깨진다. 그래서 맡지 않은 역할의 경로는 처리하지 않고 {@code 421 Misdirected Request}
 * 와 올바른 역할({@code X-App-Role-Owner})을 돌려준다. 통합 모드(역할 비어 있음)에서는 아무것도 하지 않는다.
 *
 * <p>내부 drain API 와 actuator 는 모든 노드가 각자 처리하므로 거르지 않는다.
 */
public class RoleRouteFilter extends OncePerRequestFilter {

    public static final String OWNER_HEADER = "X-App-Role-Owner";

    private static final Pattern ARENA_API = Pattern.compile("^/api/v1/(soccer|survival|duckboat)(/.*)?$");
    private static final Pattern RACING_API = Pattern.compile("^/api/v1/(kart-rooms|racing/rooms)(/.*)?$");
    private static final Pattern ARENA_WS = Pattern.compile("^/ws/([a-z]+/)?(soccer|survival|battle|duckboat)/.*$");
    private static final Pattern RACING_WS = Pattern.compile("^/ws/([a-z]+/)?(kart-race|racing)/.*$");

    private final AppRoles roles;

    public RoleRouteFilter(AppRoles roles) {
        this.roles = roles;
    }

    /** 이 경로를 맡는 역할. {@code /api/internal/} 은 노드마다 각자라 null */
    public static AppRole ownerOf(String path) {
        if (path == null || path.startsWith("/api/internal/")) return null;
        if (ARENA_API.matcher(path).matches() || ARENA_WS.matcher(path).matches()) return AppRole.ARENA;
        if (RACING_API.matcher(path).matches() || RACING_WS.matcher(path).matches()) return AppRole.RACING;
        if (path.startsWith("/api/") || path.startsWith("/ws/")) return AppRole.MAIN;
        return null;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return roles.isAll();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String path = req.getRequestURI().substring(req.getContextPath().length());
        AppRole owner = ownerOf(path);
        if (owner == null || roles.has(owner)) {
            chain.doFilter(req, res);
            return;
        }
        res.setStatus(421);
        res.setHeader(OWNER_HEADER, owner.id());
        res.setHeader("Cache-Control", "no-store");
        res.setContentType("application/json;charset=UTF-8");
        res.getWriter().write("{\"code\":\"WRONG_NODE\",\"owner\":\"" + owner.id() + "\",\"node\":\"" + roles.label()
                + "\",\"message\":\"이 서버는 이 요청을 맡지 않아요. 새로고침 후 다시 시도해 주세요.\"}");
    }
}
