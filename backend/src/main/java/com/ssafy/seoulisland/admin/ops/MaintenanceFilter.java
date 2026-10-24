package com.ssafy.seoulisland.admin.ops;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

/**
 * 점검 중에는 일반 유저의 {@code /api/v1/**} 를 503 {@code MAINTENANCE} 로 막는다.
 * 관리자 · 로그인 · 관리자 API · 상태 조회는 통과 (관리자가 점검 중에도 들어와 "점검 끝" 을 누를 수 있게).
 *
 * <p>보안 필터 뒤에 돌아 로그인 정보가 이미 있다. 판단은 {@link MaintenanceGate} 의 메모리 값만 쓴다.
 */
@Component
public class MaintenanceFilter extends OncePerRequestFilter {

    private final MaintenanceGate gate;
    private final JsonMapper json;

    public MaintenanceFilter(MaintenanceGate gate, JsonMapper json) {
        this.gate = gate;
        this.json = json;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return !path.startsWith("/api/v1/")
                || path.startsWith("/api/v1/auth/")
                || path.startsWith("/api/v1/admin/")
                || path.equals("/api/v1/status")
                || path.equals("/api/v1/me");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        var window = gate.active();
        if (window.isEmpty() || !gate.blocks(playerId())) {
            chain.doFilter(request, response);
            return;
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("code", "MAINTENANCE");
        body.put("message", window.get().message());
        body.put("details", Map.of("endsAt", window.get().endsAt().toString()));
        response.setStatus(503);
        response.setContentType("application/json;charset=UTF-8");
        response.setHeader("Retry-After", "60");
        response.getWriter().write(json.writeValueAsString(body));
    }

    private static UUID playerId() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && auth.getPrincipal() instanceof PlayerPrincipal me ? me.playerId() : null;
    }
}
