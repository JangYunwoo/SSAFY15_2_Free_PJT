package com.ssafy.seoulisland.generation.worker;

import java.io.IOException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import com.ssafy.seoulisland.config.WorkerProperties;
import com.ssafy.seoulisland.global.error.ApiV1ErrorResponse;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.global.request.RequestId;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import tools.jackson.databind.ObjectMapper;

/**
 * {@code /internal/v1/**} 서비스 인증. NPC 릴레이는 운영 nginx 가 이미 넘기는 {@code /api/internal/v1/**} 로도 온다.
 *
 * <p>사용자 세션과 완전히 분리된 신원이다(docs/mvp.md:794). worker 는 브라우저가 아니라
 * GPU 가 달린 지정 PC 이고, 사용자 쿠키를 갖지 않는다.
 *
 * <p>자격 증명은 {@code app.worker.credentials} 에 {@code id:secret} 목록으로 둔다.
 * 여러 개를 동시에 허용하므로 새 키를 추가하고 worker 를 옮긴 뒤 옛 키를 지우는 식으로
 * <b>무중단 회전</b>이 된다.
 *
 * <p>비교는 {@link WorkerProperties#matches} 가 {@code MessageDigest.isEqual} 로 한다.
 * 로그에는 worker id 만 남기고 비밀값은 절대 남기지 않는다.
 */
@Component
public class WorkerAuthFilter extends OncePerRequestFilter {

    public static final String WORKER_ID_HEADER = "X-Worker-Id";
    public static final String WORKER_SECRET_HEADER = "X-Worker-Secret";
    public static final String LEASE_TOKEN_HEADER = "X-Lease-Token";

    /** 인증된 worker id 를 컨트롤러로 넘기는 요청 속성. */
    public static final String WORKER_ID_ATTRIBUTE = "seoulisland.workerId";

    private static final String INTERNAL_PREFIX = "/internal/v1/";
    private static final String API_INTERNAL_PREFIX = "/api/internal/v1/";

    private static final Logger log = LoggerFactory.getLogger(WorkerAuthFilter.class);

    private final WorkerProperties workers;
    private final ObjectMapper json;

    public WorkerAuthFilter(WorkerProperties workers, ObjectMapper json) {
        this.workers = workers;
        this.json = json;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String uri = request.getRequestURI();
        return !uri.startsWith(INTERNAL_PREFIX) && !uri.startsWith(API_INTERNAL_PREFIX);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String workerId = request.getHeader(WORKER_ID_HEADER);
        String secret = request.getHeader(WORKER_SECRET_HEADER);

        if (workerId == null || secret == null || !workers.matches(workerId, secret)) {
            // 어떤 헤더가 틀렸는지 알려 주지 않는다. 존재하는 worker id 를 찾아내는 실마리가 된다.
            log.warn("worker 인증 실패 workerId={} requestId={}", mask(workerId), RequestId.current());
            reject(response);
            return;
        }

        request.setAttribute(WORKER_ID_ATTRIBUTE, workerId);
        chain.doFilter(request, response);
    }

    private void reject(HttpServletResponse response) throws IOException {
        response.setStatus(ErrorCode.AUTH_REQUIRED.status().value());
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write(json.writeValueAsString(
                ApiV1ErrorResponse.of(ErrorCode.AUTH_REQUIRED, "worker 자격 증명이 올바르지 않습니다.",
                        RequestId.current(), null)));
    }

    /** 로그에는 worker id 앞부분만 남긴다. 비밀값은 어떤 형태로도 남기지 않는다. */
    private static String mask(String workerId) {
        if (workerId == null || workerId.isBlank()) {
            return "(없음)";
        }
        return workerId.length() <= 3 ? "***" : workerId.substring(0, 3) + "***";
    }
}
