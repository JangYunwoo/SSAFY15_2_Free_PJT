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
 * <p>회수 대상은 {@code FOR UPDATE SKIP LOCKED} 로 집는다. worker 가 complete·fail·heartbeat 로
 * 같은 행을 잠그고 있으면 건너뛰므로 완료 보고와 회수가 서로 덮어쓰지 않는다. 같은 이유로
 * 백엔드를 여러 대 띄워도 두 인스턴스가 같은 작업을 이중으로 회수하지 않는다.
 */
@Component
public class GenerationJobRecovery {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    private static final Logger log = LoggerFactory.getLogger(GenerationJobRecovery.class);

    /** 한 회차에 회수할 최대 건수. 장애로 한꺼번에 끊겨도 트랜잭션 하나가 너무 길어지지 않게 한다. */
    static final int RECLAIM_BATCH = 100;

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
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "generation-recovery", this::recoverExpiredLeasesNow);
    }

    void recoverExpiredLeasesNow() {
        reclaim();
    }

    /** 테스트와 스케줄러가 함께 쓰는 본체. 되돌린 작업 수를 돌려준다. */
    @Transactional
    public int reclaim() {
        Instant now = Instant.now();
        // 잠긴 행(worker 가 지금 보고 중인 작업)은 건너뛰고 다음 회차에 다시 본다.
        List<GenerationJob> stale = jobs.lockExpiredLeases(now, RECLAIM_BATCH);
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
