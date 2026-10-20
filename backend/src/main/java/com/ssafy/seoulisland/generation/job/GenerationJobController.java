package com.ssafy.seoulisland.generation.job;

import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.generation.job.GenerationJobDtos.CreateJobRequest;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.JobAcceptedResponse;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.JobDetailResponse;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import jakarta.validation.Valid;

/**
 * AI 자동차 생성 작업 API (docs/mvp.md §13 MVP 3).
 *
 * <pre>
 * POST /api/v1/generation-jobs             -> 202 접수 (유료 설정이면 Idempotency-Key 필수)
 * GET  /api/v1/generation-jobs/recoverable -> 200 복구할 작업 | 204 없음
 * GET  /api/v1/generation-jobs/{jobId}     -> 200 상태
 * POST /api/v1/generation-jobs/{jobId}/retry  -> 202 재접수
 * POST /api/v1/generation-jobs/{jobId}/cancel -> 204 취소
 * </pre>
 *
 * <p>생성은 오래 걸리므로 요청을 받아 두기만 하고 {@code 202 Accepted} 로 답한다.
 * 실제 처리는 별도 worker 가 한다.
 *
 * <p>코인은 접수(생성 비용, D-26)와 저장(템플릿 가격)에서 빠진다. 생성 비용은 실패·취소면
 * 자동으로 돌려준다. 금액은 어디서도 클라이언트에게 받지 않는다.
 */
@RestController
@RequestMapping("/api/v1/generation-jobs")
public class GenerationJobController {

    private static final int KEY_MAX = 100;

    private final GenerationJobService jobs;

    public GenerationJobController(GenerationJobService jobs) {
        this.jobs = jobs;
    }

    @PostMapping
    public ResponseEntity<JobAcceptedResponse> create(
            @CurrentPlayer PlayerPrincipal me,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody CreateJobRequest request) {
        return ResponseEntity.accepted().body(jobs.create(me.playerId(), request, normalizeKey(idempotencyKey)));
    }

    /** 빈 키는 "키 없음"으로 본다. 필수 여부는 비용 설정을 아는 서비스가 정한다. */
    private static String normalizeKey(String idempotencyKey) {
        if (idempotencyKey == null || idempotencyKey.isBlank()) {
            return null;
        }
        String key = idempotencyKey.trim();
        if (key.length() > KEY_MAX) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST,
                    "Idempotency-Key 는 %d자 이내여야 합니다.".formatted(KEY_MAX));
        }
        return key;
    }

    /**
     * 차고를 다시 열었을 때 이어서 보여 줄 내 작업.
     *
     * <p>새로고침·재로그인 뒤에도 jobId 를 브라우저에 들고 있지 않아도 되도록 서버 DB 가 정본이다.
     * 보여 줄 작업이 없으면 오류가 아니라 {@code 204 No Content} 다.
     */
    @GetMapping("/recoverable")
    public ResponseEntity<JobDetailResponse> recoverable(@CurrentPlayer PlayerPrincipal me) {
        return jobs.recoverable(me.playerId())
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @GetMapping("/{jobId}")
    public ResponseEntity<JobDetailResponse> get(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID jobId) {
        return ResponseEntity.ok(jobs.get(me.playerId(), jobId));
    }

    @PostMapping("/{jobId}/retry")
    public ResponseEntity<JobAcceptedResponse> retry(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID jobId) {
        return ResponseEntity.accepted().body(jobs.retry(me.playerId(), jobId));
    }

    @PostMapping("/{jobId}/cancel")
    public ResponseEntity<Void> cancel(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID jobId) {
        jobs.cancel(me.playerId(), jobId);
        return ResponseEntity.status(HttpStatus.NO_CONTENT).build();
    }
}
