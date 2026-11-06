package com.ssafy.seoulisland.agent;

import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * 유저 시장 독점 방지 (로드맵 8단계): 에이전트 계정은 유저 장터(디자인 · 차량)에 물건을 올리거나 사지 않는다.
 * 읽기(GET)는 막지 않는다. 사람 계정은 그대로 지나간다.
 */
@Configuration
public class AgentMarketGuard implements HandlerInterceptor, WebMvcConfigurer {

    static final String[] PATHS = { "/api/v1/market/listings", "/api/v1/market/listings/*/purchase",
            "/api/v1/market/vehicle-listings", "/api/v1/market/vehicle-listings/*/purchase" };

    private final AgentAccounts accounts;

    public AgentMarketGuard(AgentAccounts accounts) {
        this.accounts = accounts;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this).addPathPatterns(PATHS);
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        if (!"POST".equalsIgnoreCase(request.getMethod())) return true;
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !(auth.getPrincipal() instanceof PlayerPrincipal me) || !accounts.isAgent(me.playerId())) return true;
        response.setStatus(HttpStatus.FORBIDDEN.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        response.getWriter().write("{\"code\":\"AGENT_MARKET_FORBIDDEN\",\"message\":\"에이전트는 유저 장터에서 사고팔지 않습니다.\"}");
        return false;
    }
}
