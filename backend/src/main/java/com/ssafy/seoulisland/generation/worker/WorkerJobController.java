package com.ssafy.seoulisland.generation.worker;

import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.generation.worker.WorkerDtos.ClaimResponse;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.CompleteRequest;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.CompleteResponse;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.FailRequest;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.FailResponse;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.HeartbeatRequest;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.HeartbeatResponse;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.ops.WorkerPresence;
import com.ssafy.seoulisland.ops.WorkerPresence.Action;
import com.ssafy.seoulisland.ops.logging.JobMdcInterceptor;

import jakarta.validation.Valid;

/**
 * AI Worker 전용 내부 API (docs/mvp.md §13 MVP 3).
 *
 * <pre>
 * POST /internal/v1/generation-jobs/claim                -> 200 작업 | 204 없음
 * POST /internal/v1/generation-jobs/{jobId}/heartbeat    -> 200 (취소 요청 전달)
 * POST /internal/v1/generation-jobs/{jobId}/complete     -> 200 검사 결과
 * POST /internal/v1/generation-jobs/{jobId}/fail         -> 200 재큐 또는 실패
 * </pre>
 *
 * <p>브라우저는 이 경로에 접근하지 않는다. 인증은 사용자 세션이 아니라
 * {@link WorkerAuthFilter} 의 서비스 자격이고, claim 이후의 호출은 그 claim 에서 받은
 * lease token 까지 맞아야 통과한다.
 *
 * <p>모든 호출은 그 worker 의 생존 신호로도 기록된다({@link WorkerPresence}). 보고가 거절돼도
 * worker 가 살아서 요청을 보냈다는 사실은 남긴다. 기록은 작업 처리와 별개라 실패해도 응답에 영향이 없다.
 */
@RestController
// 운영 nginx 는 /api/** 만 백엔드로 넘기고 /api 를 떼지 않는다. worker 의 BACKEND_URL 이 .../api 면
// /api/internal/v1/... 로 오므로 두 경로를 모두 받는다 (NpcRelayController 와 같음, 인증은 WorkerAuthFilter).
@RequestMapping({"/internal/v1/generation-jobs", "/api/internal/v1/generation-jobs"})
public class WorkerJobController {

    private static final Logger log = LoggerFactory.getLogger(WorkerJobController.class);

    private final WorkerJobService worker;
    private final WorkerPresence presence;
    private final VehicleWorkerReadiness readiness;
    private final tools.jackson.databind.ObjectMapper json;

    public WorkerJobController(WorkerJobService worker, WorkerPresence presence,VehicleWorkerReadiness readiness,tools.jackson.databind.ObjectMapper json) {
        this.worker = worker;
        this.presence = presence;
        this.readiness=readiness;this.json=json;
    }

    private tools.jackson.databind.JsonNode body(jakarta.servlet.http.HttpServletRequest request) throws java.io.IOException {
        byte[] bytes=request.getInputStream().readNBytes(2049);
        if(bytes.length>2048) throw com.ssafy.seoulisland.global.error.ApiV1Exception.of(com.ssafy.seoulisland.global.error.ErrorCode.INVALID_REQUEST);
        if(bytes.length==0) return null;
        try { return json.reader().with(tools.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(bytes); }
        catch(RuntimeException e) { throw com.ssafy.seoulisland.global.error.ApiV1Exception.of(com.ssafy.seoulisland.global.error.ErrorCode.INVALID_REQUEST); }
    }
    @PostMapping("/readiness")
    public ResponseEntity<Void> ready(@RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId,jakarta.servlet.http.HttpServletRequest request) throws java.io.IOException {
        readiness.record(workerId,body(request));return ResponseEntity.noContent().build();
    }

    @PostMapping("/claim")
    public ResponseEntity<ClaimResponse> claim(
            @RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId,jakarta.servlet.http.HttpServletRequest request) throws java.io.IOException {
        var modes=readiness.record(workerId,body(request));
        Optional<ClaimResponse> claimed = Optional.empty();
        try {
            claimed = worker.claim(workerId,modes);
        } finally {
            UUID jobId = claimed.map(ClaimResponse::jobId).orElse(null);
            JobMdcInterceptor.putJobId(jobId);
            presence.seen(workerId, jobId == null ? Action.IDLE : Action.CLAIM, jobId);
        }
        return claimed
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping("/{jobId}/heartbeat")
    public ResponseEntity<HeartbeatResponse> heartbeat(
            @RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId,
            @RequestHeader(WorkerAuthFilter.LEASE_TOKEN_HEADER) String leaseToken,
            @PathVariable UUID jobId,
            @Valid @RequestBody HeartbeatRequest request) {
        var response=report(workerId, Action.HEARTBEAT, jobId,()->worker.heartbeat(workerId, leaseToken, jobId, request));
        readiness.active(workerId);
        return ResponseEntity.ok(response);
    }

    @PostMapping("/{jobId}/complete")
    public ResponseEntity<CompleteResponse> complete(
            @RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId,
            @RequestHeader(WorkerAuthFilter.LEASE_TOKEN_HEADER) String leaseToken,
            @PathVariable UUID jobId,
            @Valid @RequestBody CompleteRequest request) {
        return ResponseEntity.ok(report(workerId, Action.COMPLETE, jobId,
                () -> worker.complete(workerId, leaseToken, jobId, request)));
    }

    @PostMapping("/{jobId}/fail")
    public ResponseEntity<FailResponse> fail(
            @RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId,
            @RequestHeader(WorkerAuthFilter.LEASE_TOKEN_HEADER) String leaseToken,
            @PathVariable UUID jobId,
            @Valid @RequestBody FailRequest request) {
        return ResponseEntity.ok(report(workerId, Action.FAIL, jobId,
                () -> worker.fail(workerId, leaseToken, jobId, request)));
    }

    /**
     * 작업 보고 공통. 생존 신호를 남기고, 보고가 거절되면 한 줄 경고를 남긴다.
     * 임대 불일치(LEASE_INVALID)가 잦으면 worker 가 회수된 작업을 계속 붙잡고 있다는 신호다.
     * 로그 문맥(requestId·jobId·workerId)은 MDC 가 붙인다. 임대 토큰은 적지 않는다.
     */
    private <T> T report(String workerId, Action action, UUID jobId, Supplier<T> call) {
        presence.seen(workerId, action, jobId);
        try {
            return call.get();
        } catch (ApiV1Exception e) {
            log.warn("event=worker_report_rejected action={} code={}", action, e.code());
            throw e;
        }
    }
}
