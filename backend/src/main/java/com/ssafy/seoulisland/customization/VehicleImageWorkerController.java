package com.ssafy.seoulisland.customization;

import java.util.UUID;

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

import com.ssafy.seoulisland.customization.VehicleImageJobDtos.ClaimResponse;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.CompleteRequest;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.CompleteResponse;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.FailRequest;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.FailResponse;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.HeartbeatRequest;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.HeartbeatResponse;
import com.ssafy.seoulisland.generation.worker.WorkerAuthFilter;
import com.ssafy.seoulisland.global.error.ApiV1Exception;

/**
 * 사진 분석 worker 전용 내부 API (docs/api/vehicle-customization-api.md §7).
 *
 * <pre>
 * POST /internal/v1/vehicle-image-jobs/claim             -> 200 작업 | 204 없음
 * POST /internal/v1/vehicle-image-jobs/{jobId}/heartbeat -> 200 (cancelRequested)
 * POST /internal/v1/vehicle-image-jobs/{jobId}/complete  -> 200
 * POST /internal/v1/vehicle-image-jobs/{jobId}/fail      -> 200
 * </pre>
 *
 * <p>GLB 생성({@code /internal/v1/generation-jobs})과 경로·표가 분리된다. 인증은 {@link WorkerAuthFilter} 의
 * 서비스 자격이 맡는다. 로그에는 lease token·signed URL 을 남기지 않는다.
 */
@RestController
// /api/internal/v1/... 도 받는다 (WorkerJobController 와 같은 이유).
@RequestMapping({"/internal/v1/vehicle-image-jobs", "/api/internal/v1/vehicle-image-jobs"})
public class VehicleImageWorkerController {

    private static final Logger log = LoggerFactory.getLogger(VehicleImageWorkerController.class);

    private final VehicleImageWorkerService worker;

    public VehicleImageWorkerController(VehicleImageWorkerService worker) {
        this.worker = worker;
    }

    @PostMapping("/claim")
    public ResponseEntity<ClaimResponse> claim(
            @RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId) {
        return worker.claim(workerId).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping("/{jobId}/heartbeat")
    public HeartbeatResponse heartbeat(
            @RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId,
            @RequestHeader(name = WorkerAuthFilter.LEASE_TOKEN_HEADER, required = false) String leaseToken,
            @PathVariable UUID jobId,
            @RequestBody HeartbeatRequest request) {
        try {
            return worker.heartbeat(workerId, leaseToken, jobId, request);
        } catch (ApiV1Exception e) {
            throw rejected("heartbeat", jobId, e);
        }
    }

    @PostMapping("/{jobId}/complete")
    public CompleteResponse complete(
            @RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId,
            @RequestHeader(name = WorkerAuthFilter.LEASE_TOKEN_HEADER, required = false) String leaseToken,
            @PathVariable UUID jobId,
            @RequestBody CompleteRequest request) {
        try {
            return worker.complete(workerId, leaseToken, jobId, request);
        } catch (ApiV1Exception e) {
            throw rejected("complete", jobId, e);
        }
    }

    @PostMapping("/{jobId}/fail")
    public FailResponse fail(
            @RequestAttribute(WorkerAuthFilter.WORKER_ID_ATTRIBUTE) String workerId,
            @RequestHeader(name = WorkerAuthFilter.LEASE_TOKEN_HEADER, required = false) String leaseToken,
            @PathVariable UUID jobId,
            @RequestBody FailRequest request) {
        try {
            return worker.fail(workerId, leaseToken, jobId, request);
        } catch (ApiV1Exception e) {
            throw rejected("fail", jobId, e);
        }
    }

    /** 거절된 보고 한 줄. 잦은 JOB_LEASE_LOST 는 worker 가 회수된 작업을 붙잡고 있다는 신호다. */
    private static ApiV1Exception rejected(String action, UUID jobId, ApiV1Exception e) {
        log.warn("event=vehicle_image_report_rejected action={} jobId={} code={}", action, jobId, e.code());
        return e;
    }
}
