package com.ssafy.seoulisland.ops.logging;

import java.util.Map;
import java.util.UUID;

import org.slf4j.MDC;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.HandlerMapping;

import com.ssafy.seoulisland.generation.worker.WorkerAuthFilter;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * 요청 처리 중 남는 모든 로그에 {@code jobId}·{@code workerId} 를 붙인다.
 *
 * <p>{@code requestId} 는 {@code RequestId} 필터가 이미 MDC 에 넣는다. 여기서는 경로의
 * {@code {jobId}} 와 인증된 worker id 를 더한다. 그러면 로그 줄마다 직접 적지 않아도
 * {@code grep jobId=<id>} 하나로 사용자 요청·worker 보고·서버 처리 로그가 모두 걸린다.
 *
 * <p>경로 변수는 UUID 형식일 때만 넣는다. 아무 문자열이나 로그 문맥에 넣으면 로그 위조의
 * 통로가 된다. worker id 는 인증 필터를 통과한 값만 들어온다.
 */
public class JobMdcInterceptor implements HandlerInterceptor {

    public static final String JOB_ID = "jobId";
    public static final String WORKER_ID = "workerId";

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        Object vars = request.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE);
        if (vars instanceof Map<?, ?> map && map.get(JOB_ID) instanceof String jobId && isUuid(jobId)) {
            MDC.put(JOB_ID, jobId);
        }
        if (request.getAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) instanceof String workerId) {
            MDC.put(WORKER_ID, workerId);
        }
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler,
            Exception ex) {
        MDC.remove(JOB_ID);
        MDC.remove(WORKER_ID);
    }

    /** claim 처럼 경로에 작업 id 가 없고 처리 중에 정해지는 경우 컨트롤러가 직접 넣는다. */
    public static void putJobId(UUID jobId) {
        if (jobId != null) {
            MDC.put(JOB_ID, jobId.toString());
        }
    }

    private static boolean isUuid(String value) {
        try {
            UUID.fromString(value);
            return value.length() == 36;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }
}
