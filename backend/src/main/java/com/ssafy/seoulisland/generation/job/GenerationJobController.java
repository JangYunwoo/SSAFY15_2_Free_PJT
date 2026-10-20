package com.ssafy.seoulisland.generation.job;

import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.analytics.AnalyticsRecorder;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.CreateJobRequest;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.JobAcceptedResponse;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.JobDetailResponse;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import jakarta.validation.Valid;

/**
 * AI 자동차 생성 작업 API (docs/mvp.md §13 MVP 3).
 *
 * <pre>
 * POST /api/v1/generation-jobs             -> 202 접수
 * GET  /api/v1/generation-jobs/recoverable -> 200 복구할 작업 | 204 없음
 * GET  /api/v1/generation-jobs/{jobId}     -> 200 상태
 * POST /api/v1/generation-jobs/{jobId}/retry  -> 202 재접수
 * POST /api/v1/generation-jobs/{jobId}/cancel -> 204 취소
 * </pre>
 *
 * <p>생성은 오래 걸리므로 요청을 받아 두기만 하고 {@code 202 Accepted} 로 답한다.
 * 실제 처리는 별도 worker 가 한다. 생성·미리보기는 무료이고, 코인은 6단계 저장에서만 빠진다.
 */
@RestController
@RequestMapping("/api/v1/generation-jobs")
public class GenerationJobController {

    private final GenerationJobService jobs;
    private final AnalyticsRecorder analytics;

    public GenerationJobController(GenerationJobService jobs, AnalyticsRecorder analytics) {
        this.jobs = jobs;
        this.analytics = analytics;
    }

    /**
     * 분석 기록은 트랜잭션 밖인 여기서 한다. 접수는 커밋된 뒤에만 "시작"으로 세고,
     * 거절은 서비스 트랜잭션이 롤백되므로 안에서 남기면 함께 사라진다.
     */
    @PostMapping
    public ResponseEntity<JobAcceptedResponse> create(
            @CurrentPlayer PlayerPrincipal me,
            @Valid @RequestBody CreateJobRequest request) {
        JobAcceptedResponse accepted;
        try {
            accepted = jobs.create(me.playerId(), request);
        } catch (RuntimeException e) {
            analytics.generationRejected(me.playerId(), e);
            throw e;
        }
        analytics.generationStarted(me.playerId(), accepted.jobId(), accepted.userRetryCount());
        return ResponseEntity.accepted().body(accepted);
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
        JobAcceptedResponse accepted = jobs.retry(me.playerId(), jobId);
        // 사용자 재생성은 같은 작업의 새 회차다. 회차가 달라 앞 회차의 시작과 겹치지 않는다.
        analytics.generationStarted(me.playerId(), accepted.jobId(), accepted.userRetryCount());
        return ResponseEntity.accepted().body(accepted);
    }

    @PostMapping("/{jobId}/cancel")
    public ResponseEntity<Void> cancel(
            @CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID jobId) {
        jobs.cancel(me.playerId(), jobId);
        return ResponseEntity.status(HttpStatus.NO_CONTENT).build();
    }
}
