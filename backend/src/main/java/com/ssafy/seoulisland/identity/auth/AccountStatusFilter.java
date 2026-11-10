package com.ssafy.seoulisland.identity.auth;

import java.io.IOException;
import java.util.Map;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

/** Recheck persisted status so a session created concurrently with withdrawal cannot survive. */
final class AccountStatusFilter extends OncePerRequestFilter {
    private final JdbcClient db;
    private final ObjectMapper json;
    private final SessionAudit sessionAudit;
    AccountStatusFilter(JdbcClient db,ObjectMapper json,SessionAudit sessionAudit) {
        this.db=db; this.json=json; this.sessionAudit=sessionAudit;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain)
            throws ServletException,IOException {
        var auth=SecurityContextHolder.getContext().getAuthentication();
        if (auth!=null && auth.getPrincipal() instanceof PlayerPrincipal me && db.sql(
                "SELECT EXISTS(SELECT 1 FROM accounts WHERE id=? AND status='DELETED')")
                .param(me.accountId()).query(Boolean.class).single()) {
            var session=request.getSession(false);
            if (session!=null) sessionAudit.terminate(session,me.playerId(),SessionAudit.Reason.ACCOUNT_DELETED);
            SecurityContextHolder.clearContext();
            response.setStatus(401);
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write(json.writeValueAsString(Map.of("code","AUTH_REQUIRED","message","탈퇴한 계정입니다. 다시 로그인해 주세요.","details",Map.of())));
            return;
        }
        chain.doFilter(request,response);
    }
}
