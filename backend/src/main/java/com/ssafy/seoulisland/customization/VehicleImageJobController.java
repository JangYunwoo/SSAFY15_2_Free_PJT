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
}
