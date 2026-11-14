package com.ssafy.seoulisland.global.ratelimit;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import com.ssafy.seoulisland.global.error.ApiV1ErrorResponse;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.global.request.RequestId;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import tools.jackson.databind.ObjectMapper;

/**
 * {@code /api/v1} 호출 빈도 제한. 상태 변경과 조회를 다른 바구니로 센다.
 *
 * <p>생성 횟수 제한(3단계)과는 다른 층이다. 그쪽은 "자동차를 몇 대 만들 수 있나"라는
 * 업무 규칙이고, 이쪽은 "초당 몇 번 두드릴 수 있나"라는 보호 장치다. 업로드 presign 처럼
 * 업무 제한이 걸리지 않는 호출도 무한정 반복하면 스토리지 비용과 DB 부하가 그대로 올라간다.
 *
 * <p>행위자 기준은 로그인했으면 playerId, 아니면 원격 주소다. 로그인 사용자를 IP 로 묶으면
 * 같은 공유기 뒤의 사용자들이 서로를 막는다.
 *
 * <p><b>한계</b>: 계수기가 프로세스 메모리에 있다. 백엔드가 한 대라는 현재 전제
 * (README "백엔드는 한 대로 띄워야 해요")에서만 정확하다. 여러 대로 늘리면 공유 저장소가
 * 필요하다. 재시작하면 창이 초기화되는 것도 같은 이유다.
 */
@Component
// 보안 필터 체인(기본 -100) 뒤에 둔다. 그래야 SecurityContext 가 채워져
// 로그인 사용자를 IP 가 아니라 playerId 로 묶을 수 있다.
@Order(Ordered.LOWEST_PRECEDENCE - 10)
public class RateLimitFilter extends OncePerRequestFilter {

    private static final String PREFIX = "/api/v1/";

    private final Map<String, Window> windows = new ConcurrentHashMap<>();
    private final ObjectMapper json;
    private final int maxRequests;
    private final int maxReadRequests;
    private final Duration window;

    public RateLimitFilter(ObjectMapper json,
            @Value("${app.rate-limit.max-requests:60}") int maxRequests,
            @Value("${app.rate-limit.max-read-requests:600}") int maxReadRequests,
            @Value("${app.rate-limit.window:1m}") Duration window) {
        this.json = json;
        this.maxRequests = maxRequests;
        this.maxReadRequests = maxReadRequests;
        this.window = window;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if (!request.getRequestURI().startsWith(PREFIX)) {
            return true;
        }
        return "OPTIONS".equalsIgnoreCase(request.getMethod());
    }

    /**
     * 조회는 쓰기와 다른 바구니로 넉넉하게 센다 (기본 분당 600 = 초당 10).
     *
     * <p>상태 폴링은 정상 사용 방식이라 쓰기 상한에 넣으면 안 된다. 그렇다고 아예 풀어 두면
     * 탭 여러 개·버그 난 클라이언트의 폴링 폭주가 그대로 DB 로 간다. 정상 폴링(2~10초 간격)의
     * 수십 배라 일반 사용자는 닿지 않는다.
     */
    private static boolean isRead(HttpServletRequest request) {
        return "GET".equalsIgnoreCase(request.getMethod()) || "HEAD".equalsIgnoreCase(request.getMethod())
                // A conversation lease refresh is polling, not a new chat/game command.
                || "POST".equalsIgnoreCase(request.getMethod()) && request.getRequestURI().equals("/api/v1/agent-conversations/keepalive");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        boolean read = isRead(request);
        int limit = read ? maxReadRequests : maxRequests;
        String actor = (read ? "read:" : "write:") + actorOf(request);
        Window counter = windows.compute(actor, (key, existing) -> {
            Instant now = Instant.now();
            if (existing == null || existing.startedAt.plus(window).isBefore(now)) {
                return new Window(now);
            }
            return existing;
        });

        if (counter.count.incrementAndGet() > limit) {
            Instant retryAt = counter.startedAt.plus(window);
            long retryAfter = Math.max(1, Duration.between(Instant.now(), retryAt).toSeconds());
            response.setStatus(ErrorCode.RATE_LIMITED.status().value());
            response.setHeader("Retry-After", Long.toString(retryAfter));
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write(json.writeValueAsString(ApiV1ErrorResponse.of(
                    ErrorCode.RATE_LIMITED, null, RequestId.current(),
                    Map.of("retryAfterSeconds", retryAfter, "maxRequests", limit))));
            return;
        }
        chain.doFilter(request, response);
    }

    /** 오래된 창을 치운다. 두지 않으면 IP 마다 항목이 쌓여 메모리가 샌다. */
    @org.springframework.scheduling.annotation.Scheduled(fixedDelayString = "${app.rate-limit.sweep-ms:60000}")
    public void sweep() {
        Instant cutoff = Instant.now().minus(window).minus(window);
        windows.entrySet().removeIf(entry -> entry.getValue().startedAt.isBefore(cutoff));
    }

    private String actorOf(HttpServletRequest request) {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.isAuthenticated()
                && !"anonymousUser".equals(authentication.getPrincipal())) {
            return "player:" + authentication.getName();
        }
        return "ip:" + request.getRemoteAddr();
    }

    private static final class Window {
        private final Instant startedAt;
        private final AtomicInteger count = new AtomicInteger();

        private Window(Instant startedAt) {
            this.startedAt = startedAt;
        }
    }
}
