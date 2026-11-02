package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.server.PathContainer;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.cors.CorsUtils;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.util.ServletRequestPathUtils;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;

/**
 * 관리자 경로 안전망. {@code /api/v1/admin/**} 요청은 컨트롤러에 닿기 전에 여기서 {@link AdminGuard} 검사를 받는다.
 * 컨트롤러가 {@code admins.require(...)} 를 빼먹어도 로그인만 한 회원은 403 {@code NOT_OWNER} 로 막힌다.
 *
 * <p>예외는 {@code /api/v1/admin/auth/**} (GitLab 로그인 — 로그인 전에 부른다) 하나뿐이다.
 * 비로그인은 그 앞 {@code SecurityConfig} 가 401, 정지(GAME_BAN) 는 {@code SanctionFilter} 가 403 으로 먼저 막는다.
 * 매핑이 있는 컨트롤러 메서드에만 검사한다 (없는 주소 404 는 DB 를 읽지 않는다).
 *
 * <p>Security 필터가 아니라 인터셉터라서, 오류가 다른 관리자 오류와 같은 {@link ApiV1Exception} 형식으로 나간다.
 */
@Component
public class AdminPathInterceptor implements HandlerInterceptor {

    /** 인터셉터를 거는 경로 */
    public static final String ADMIN_PATTERN = "/api/v1/admin/**";
    /** 유일한 예외 (로그인 전 GitLab 로그인) */
    public static final String EXCLUDED_PATTERN = "/api/v1/admin/auth/**";

    private static final PathPattern ADMIN = PathPatternParser.defaultInstance.parse(ADMIN_PATTERN);
    private static final PathPattern EXCLUDED = PathPatternParser.defaultInstance.parse(EXCLUDED_PATTERN);

    private static final Logger log = LoggerFactory.getLogger(AdminPathInterceptor.class);

    private final AdminGuard admins;
    private final MeterRegistry meters;

    public AdminPathInterceptor(AdminGuard admins) {
        this(admins, (MeterRegistry) null);
    }

    @Autowired
    public AdminPathInterceptor(AdminGuard admins, ObjectProvider<MeterRegistry> meters) {
        this(admins, meters.getIfAvailable());
    }

    AdminPathInterceptor(AdminGuard admins, MeterRegistry meters) {
        this.admins = admins;
        this.meters = meters;
    }

    /** 이 경로가 관리자 검사 대상인지. 등록 패턴과 같은 규칙을 한 번 더 본다 (등록이 바뀌어도 안 새게). */
    public static boolean covers(String path) {
        if (path == null) {
            return false;
        }
        PathContainer p = PathContainer.parsePath(path);
        return ADMIN.matches(p) && !EXCLUDED.matches(p);
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (!(handler instanceof HandlerMethod) || CorsUtils.isPreFlightRequest(request) || !covers(path(request))) {
            return true;
        }
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || auth instanceof AnonymousAuthenticationToken || !(auth.getPrincipal() instanceof PlayerPrincipal me)) {
            throw ApiV1Exception.of(ErrorCode.AUTH_REQUIRED);
        }
        if (!admins.isActiveAdmin(me.accountId())) {
            throw ApiV1Exception.of(ErrorCode.NOT_OWNER, "관리자 권한이 필요합니다.");
        }
        return true;
    }

    /**
     * 감사 누락 검출 (9번 2-b). {@link AdminWrite} 핸들러가 2xx 로 끝났는데 {@link AdminAuditLog} 기록이 0건이고
     * {@link AdminAuditLog#noChange()} 표시도 없으면 오류 로그 + 카운터 {@code admin.audit.missing{action}}.
     * 요청은 이미 끝났으므로 응답은 바꾸지 않는다 (알림용).
     */
    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler, Exception ex) {
        if (missingAudit(request, response, handler, ex)) {
            String action = ((HandlerMethod) handler).getMethodAnnotation(AdminWrite.class).value();
            log.error("event=admin_audit_missing action={} method={} path={} status={}", action, request.getMethod(),
                    path(request), response.getStatus());
            if (meters != null) {
                meters.counter("admin.audit.missing", "action", action).increment();
            }
        }
    }

    /** 감사 기록이 있어야 했는데 없는지. */
    static boolean missingAudit(HttpServletRequest request, HttpServletResponse response, Object handler, Exception ex) {
        if (ex != null || !(handler instanceof HandlerMethod hm)) {
            return false;
        }
        AdminWrite write = hm.getMethodAnnotation(AdminWrite.class);
        if (write == null || !write.audited()) {
            return false;
        }
        int status = response.getStatus();
        if (status < 200 || status >= 300) {
            return false;
        }
        Object count = request.getAttribute(AdminAuditLog.COUNT_ATTR);
        boolean recorded = count instanceof Integer n && n > 0;
        return !recorded && !Boolean.TRUE.equals(request.getAttribute(AdminAuditLog.NO_CHANGE_ATTR));
    }

    private static String path(HttpServletRequest request) {
        if (ServletRequestPathUtils.hasParsedRequestPath(request)) {
            return ServletRequestPathUtils.getParsedRequestPath(request).pathWithinApplication().value();
        }
        String uri = request.getRequestURI();
        String context = request.getContextPath();
        return context != null && !context.isEmpty() && uri.startsWith(context) ? uri.substring(context.length()) : uri;
    }
}
