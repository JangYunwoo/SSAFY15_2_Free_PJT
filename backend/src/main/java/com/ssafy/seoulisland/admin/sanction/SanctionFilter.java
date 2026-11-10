package com.ssafy.seoulisland.admin.sanction;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.identity.auth.SessionAudit;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

/**
 * 이용 정지된 회원의 {@code /api/v1/**} 요청을 403 {@code ACCOUNT_BANNED} 로 막고 세션을 끝낸다.
 * 정지 발급 때 세션을 지우지만, 로그인과 정지가 겹쳐 새 세션이 남아도 다음 요청에서 여기서 막힌다.
 * 판단은 {@link SanctionCache} 메모리 값만 본다 (요청마다 DB 를 읽지 않음).
 */
@Component
public class SanctionFilter extends OncePerRequestFilter {

    private final SanctionCache cache;
    private final JsonMapper json;
    private final SessionAudit sessionAudit;

    public SanctionFilter(SanctionCache cache, JsonMapper json, SessionAudit sessionAudit) {
        this.cache = cache;
        this.json = json;
        this.sessionAudit = sessionAudit;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return !path.startsWith("/api/v1/") || path.equals("/api/v1/auth/login") || path.equals("/api/v1/auth/csrf")
                || path.equals("/api/v1/status");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        SanctionCache.Active ban = auth != null && auth.getPrincipal() instanceof PlayerPrincipal me ? cache.ban(me.playerId()) : null;
        if (ban == null) {
            chain.doFilter(request, response);
            return;
        }
        HttpSession session = request.getSession(false);
        if (session != null) {
            sessionAudit.terminate(session, ((PlayerPrincipal) auth.getPrincipal()).playerId(), SessionAudit.Reason.GAME_BAN);
        }
        SecurityContextHolder.clearContext();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("code", "ACCOUNT_BANNED");
        body.put("message", SanctionCache.banMessage(ban));
        body.put("details", SanctionCache.details(ban));
        response.setStatus(403);
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write(json.writeValueAsString(body));
    }
}
