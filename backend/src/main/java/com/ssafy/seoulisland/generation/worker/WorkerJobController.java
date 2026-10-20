package com.ssafy.seoulisland.generation.worker;

import java.util.UUID;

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
 */
@RestController
@RequestMapping("/internal/v1/generation-jobs")
public class WorkerJobController {

    private final WorkerJobService worker;

    public WorkerJobController(WorkerJobService worker) {
        this.worker = worker;
    }

    @PostMapping("/claim")
    public ResponseEntity<ClaimResponse> claim(
            @RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId) {
        return worker.claim(workerId)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping("/{jobId}/heartbeat")
    public ResponseEntity<HeartbeatResponse> heartbeat(
            @RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId,
            @RequestHeader(WorkerAuthFilter.LEASE_TOKEN_HEADER) String leaseToken,
            @PathVariable UUID jobId,
            @Valid @RequestBody HeartbeatRequest request) {
        return ResponseEntity.ok(worker.heartbeat(workerId, leaseToken, jobId, request));
    }

    @PostMapping("/{jobId}/complete")
    public ResponseEntity<CompleteResponse> complete(
            @RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId,
            @RequestHeader(WorkerAuthFilter.LEASE_TOKEN_HEADER) String leaseToken,
            @PathVariable UUID jobId,
            @Valid @RequestBody CompleteRequest request) {
        return ResponseEntity.ok(worker.complete(workerId, leaseToken, jobId, request));
    }

    @PostMapping("/{jobId}/fail")
    public ResponseEntity<FailResponse> fail(
            @RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId,
            @RequestHeader(WorkerAuthFilter.LEASE_TOKEN_HEADER) String leaseToken,
            @PathVariable UUID jobId,
            @Valid @RequestBody FailRequest request) {
        return ResponseEntity.ok(worker.fail(workerId, leaseToken, jobId, request));
    }
}
