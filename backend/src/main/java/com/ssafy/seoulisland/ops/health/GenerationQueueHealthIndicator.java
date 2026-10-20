package com.ssafy.seoulisland.ops.health;

import org.springframework.boot.health.contributor.AbstractHealthIndicator;
import org.springframework.boot.health.contributor.Health;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.ops.GenerationQueueInspector;
import com.ssafy.seoulisland.ops.GenerationQueueInspector.QueueSnapshot;

/**
 * 생성 대기열 (health 이름 {@code generationQueue}).
 *
 * <p>밀린 대기 작업이나 멈춘 실행 작업이 있으면 DEGRADED. 판정 기준은
 * {@link GenerationQueueInspector} 에 있다.
 */
@Component("generationQueueHealthIndicator")
public class GenerationQueueHealthIndicator extends AbstractHealthIndicator {

    private final GenerationQueueInspector inspector;

    public GenerationQueueHealthIndicator(GenerationQueueInspector inspector) {
        super("생성 대기열 상태 확인 실패");
        this.inspector = inspector;
    }

    @Override
    protected void doHealthCheck(Health.Builder builder) {
        QueueSnapshot snapshot = inspector.inspect();
        builder.withDetail("queued", snapshot.queued())
                .withDetail("running", snapshot.running())
                .withDetail("staleQueued", snapshot.staleQueued())
                .withDetail("stuckRunning", snapshot.stuckRunning());
        if (snapshot.oldestQueuedAgeSeconds() != null) {
            builder.withDetail("oldestQueuedAgeSeconds", snapshot.oldestQueuedAgeSeconds());
        }
        if (!snapshot.staleQueuedJobIds().isEmpty()) {
            builder.withDetail("staleQueuedJobIds", snapshot.staleQueuedJobIds());
        }
        if (!snapshot.stuckRunningJobIds().isEmpty()) {
            builder.withDetail("stuckRunningJobIds", snapshot.stuckRunningJobIds());
        }
        if (snapshot.healthy()) {
            builder.up();
        } else {
            builder.status(OpsHealth.DEGRADED);
        }
    }
}
