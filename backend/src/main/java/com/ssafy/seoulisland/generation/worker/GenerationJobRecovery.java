package com.ssafy.seoulisland.generation.worker;

import java.time.Duration;
import java.time.Instant;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.analytics.AnalyticsRecorder;
import com.ssafy.seoulisland.analytics.FailureCodes;
import com.ssafy.seoulisland.config.GenerationProperties;
import com.ssafy.seoulisland.generation.GenerationJob;
import com.ssafy.seoulisland.generation.GenerationJobRepository;
import com.ssafy.seoulisland.generation.JobStatus;
import com.ssafy.seoulisland.generation.charge.GenerationChargeService;
import com.ssafy.seoulisland.generation.ops.GenerationObservability.GenerationJobEvent;

/**
 * 임대가 끊긴 작업 회수.
 *
 * <p>worker 가 죽거나 네트워크가 끊기면 작업은 "실행 중"인 채로 영원히 남는다. 사용자는
 * 진행 막대만 보고, 그 사용자는 동시 작업 제한에 걸려 새로 만들지도 못한다.
 *
 * <p>그래서 lease 만료를 기준으로 되돌린다. 재시도 예산이 남아 있으면 대기열로 돌리고,
 * 다 썼으면 TIMEOUT 으로 끝낸다 (docs/mvp.md:456). 사용자가 취소를 요청해 둔 작업은
 * 되살리지 않고 바로 끝낸다. 실행 중 취소의 생성 비용 환불은 여기서 일어난다 — worker 는
 * 취소를 알아차리면 아무것도 보고하지 않고 작업을 놓기 때문이다.
 *
 * <p>단일 인스턴스를 전제한다(README "백엔드는 한 대"). 여러 대로 늘릴 때는 이 스케줄러에
 * 잠금이 필요하다 — 7단계에서 다룬다.
 */
@Component
public class GenerationJobRecovery {

    private static final Logger log = LoggerFactory.getLogger(GenerationJobRecovery.class);

    private final GenerationJobRepository jobs;
    private final GenerationProperties generation;
    private final ApplicationEventPublisher events;
    private final AnalyticsRecorder analytics;
    private final GenerationChargeService billing;

    public GenerationJobRecovery(GenerationJobRepository jobs, GenerationProperties generation,
            ApplicationEventPublisher events, AnalyticsRecorder analytics, GenerationChargeService billing) {
        this.jobs = jobs;
        this.generation = generation;
        this.events = events;
        this.analytics = analytics;
        this.billing = billing;
    }

    /**
     * 스케줄러 진입점.
     *
     * <p>{@code @Transactional} 이 여기에도 붙어야 한다. 스케줄러는 이 메서드를 프록시로
     * 부르지만, 이 메서드가 {@code this.reclaim()} 을 자기호출하면 프록시를 거치지 않아
     * {@code reclaim()} 의 {@code @Transactional} 이 적용되지 않는다. 그러면 엔티티가
     * 분리(detached) 상태로 바뀌어 회수 결과가 커밋되지 않고 조용히 사라진다
     * (ERROR_LOG ERR-20261019-012).
     */
    @Scheduled(fixedDelayString = "${app.generation.recovery-interval-ms:15000}")
    @Transactional
    public void recoverExpiredLeases() {
        reclaim();
    }

    /** 테스트와 스케줄러가 함께 쓰는 본체. 되돌린 작업 수를 돌려준다. */
    @Transactional
    public int reclaim() {
        Instant now = Instant.now();
        List<GenerationJob> stale = jobs.findByStatusInAndLeaseExpiresAtBefore(
                List.of(JobStatus.PREPROCESSING, JobStatus.GENERATING, JobStatus.STYLING,
                        JobStatus.OPTIMIZING, JobStatus.VALIDATING),
                now);
        for (GenerationJob job : stale) {
            boolean budgetLeft = job.getAttemptCount() < generation.maxSystemRetries();
            if (job.cancelRequested()) {
                job.cancel(now);
                analytics.generationFailed(job, FailureCodes.CANCELLED);
            } else if (budgetLeft) {
                // 시스템 재시도는 사용자에게 아직 실패가 아니다. 분석 이벤트를 남기지 않는다.
                // worker 가 죽은 원인(GPU 멈춤 · 네트워크)이 아직 남아 있을 수 있어 바로 집지 않는다.
                job.requeue(now, now.plus(generation.systemRetryDelay(job.getAttemptCount() + 1)));
            } else {
                job.timeout(now);
                analytics.generationFailed(job, FailureCodes.TIMEOUT);
            }
            // CANCELLED·TIMEOUT 이면 환불, 다시 대기열이면 비용을 그대로 묶어 둔다.
            billing.settle(job);
            log.warn("임대가 끊긴 작업을 회수했습니다 jobId={} -> {} attemptCount={}",
                    job.getId(), job.getStatus(), job.getAttemptCount());
            events.publishEvent(GenerationJobEvent.finished(job.getId().toString(), job.getStatus(),
                    null, "LEASE_EXPIRED", Duration.between(job.getCreatedAt(), now)));
        }
        return stale.size();
    }
}
