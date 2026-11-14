package com.ssafy.seoulisland.generation.worker;

import java.time.*;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.context.ApplicationEventPublisher;
import com.ssafy.seoulisland.generation.*;
import com.ssafy.seoulisland.generation.charge.GenerationChargeService;
import com.ssafy.seoulisland.generation.ops.GenerationObservability.GenerationJobEvent;
import com.ssafy.seoulisland.analytics.AnalyticsRecorder;
import com.ssafy.seoulisland.ops.OpsProperties;
import com.ssafy.seoulisland.ops.role.MainJobGate;

/** A new admission cannot leave a charge held forever if its worker disappears before claim. */
@Component
public class UnavailableGenerationRecovery {
    private final GenerationJobRepository jobs;
    private final GenerationChargeService billing;
    private final AnalyticsRecorder analytics;
    private final ApplicationEventPublisher events;
    private final OpsProperties ops;
    private MainJobGate gate;
    public UnavailableGenerationRecovery(GenerationJobRepository jobs,GenerationChargeService billing,
            AnalyticsRecorder analytics,ApplicationEventPublisher events,OpsProperties ops) {
        this.jobs=jobs;this.billing=billing;this.analytics=analytics;this.events=events;this.ops=ops;
    }
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    void gate(MainJobGate gate) { this.gate=gate; }
    @Scheduled(fixedDelayString="${app.generation.recovery-interval-ms:15000}")
    @Transactional
    public void scheduled() { MainJobGate.run(gate,"generation-unavailable-recovery",this::recoverNow); }
    @Transactional
    public int recoverNow() {
        Instant now=Instant.now();
        // Reuse the existing operational queue-stale threshold (10 minutes),
        // and the initialized-worker freshness window. Locking races safely
        // with normal claim/cancel; older NULL-protocol admissions are untouched.
        var expired=jobs.lockUnavailableQueued(VehicleWorkerReadiness.PROTOCOL,now.minus(ops.queueStaleAfter()),
            now.minus(VehicleWorkerReadiness.FRESH),now,100);
        for(var job:expired) {
            job.fail("GENERATION_WORKER_UNAVAILABLE","생성 서버 연결이 끊겨 작업을 시작하지 못했습니다. 서버가 준비된 뒤 다시 시도하세요.",now);
            billing.settle(job);
            analytics.generationFailed(job,"GENERATION_WORKER_UNAVAILABLE");
            events.publishEvent(GenerationJobEvent.finished(job.getId().toString(),job.getStatus(),null,
                "GENERATION_WORKER_UNAVAILABLE",Duration.between(job.getCreatedAt(),now)));
        }
        return expired.size();
    }
}
