package com.ssafy.seoulisland.customization;

import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.customization.IdempotentOperations.Result;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.AnalyzeRequest;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.JobAccepted;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.JobCancelled;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.JobResponse;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import tools.jackson.databind.JsonNode;

/**
 * 실차 사진 분석 (docs/api/vehicle-customization-api.md §6).
 *
 * <pre>
 * POST /api/v1/vehicle-images/analyze             -> 202 접수 (Idempotency-Key)
 * GET  /api/v1/vehicle-images/jobs/{jobId}        -> 200 상태·후보
 * POST /api/v1/vehicle-images/jobs/{jobId}/retry  -> 202 재접수
 * POST /api/v1/vehicle-images/jobs/{jobId}/cancel -> 200 취소
 * GET  /api/v1/vehicle-images/jobs/latest         -> 200 가장 최근 분석 (하루 안) · 204 없음  (9단계: 새로고침 복구)
 * DELETE /api/v1/vehicle-images/jobs/{jobId}/source -> 204 원본 사진 지우기 (끝난 분석만)
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/vehicle-images")
public class VehicleImageJobController {

    private final VehicleImageJobService jobs;

    public VehicleImageJobController(VehicleImageJobService jobs) {
        this.jobs = jobs;
    }

    @PostMapping("/analyze")
    public ResponseEntity<JsonNode> analyze(
            @CurrentPlayer PlayerPrincipal me,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody AnalyzeRequest request) {
        IdempotentOperations.requireKey(idempotencyKey);
        Result result = jobs.analyze(me.playerId(), idempotencyKey, request);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @GetMapping("/jobs/{jobId}")
    public JobResponse get(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID jobId) {
        return jobs.get(me.playerId(), jobId);
    }

    @PostMapping("/jobs/{jobId}/retry")
    public ResponseEntity<JobAccepted> retry(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID jobId) {
        return ResponseEntity.accepted().body(jobs.retry(me.playerId(), jobId));
    }

    @PostMapping("/jobs/{jobId}/cancel")
    public JobCancelled cancel(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID jobId) {
        return jobs.cancel(me.playerId(), jobId);
    }

    /** 새로고침 복구: 내 가장 최근 분석 (하루 안). 없으면 204 */
    @GetMapping("/jobs/latest")
    public ResponseEntity<JobResponse> latest(@CurrentPlayer PlayerPrincipal me) {
        return jobs.latest(me.playerId()).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }

    /** 끝난 분석의 원본 사진 지우기 (결과 후보는 남음). 진행 중이면 409 */
    @org.springframework.web.bind.annotation.DeleteMapping("/jobs/{jobId}/source")
    public ResponseEntity<Void> deleteSource(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID jobId) {
        jobs.deleteSource(me.playerId(), jobId);
        return ResponseEntity.noContent().build();
    }
}
