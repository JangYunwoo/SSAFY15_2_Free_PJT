package com.ssafy.seoulisland.ops.health;

import java.util.List;
import java.util.Map;

import org.springframework.boot.health.contributor.AbstractHealthIndicator;
import org.springframework.boot.health.contributor.Health;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.ops.OpsProperties;
import com.ssafy.seoulisland.ops.WorkerPresence;
import com.ssafy.seoulisland.ops.WorkerPresence.WorkerSeen;

/**
 * AI Worker 생존 (health 이름 {@code aiWorker}).
 *
 * <ul>
 *   <li>UP — {@code app.ops.worker-stale-after} 안에 활동한 worker 가 하나 이상</li>
 *   <li>DEGRADED — 본 적은 있지만 모두 그 시간보다 오래 조용함 ({@code reason=WORKER_HEARTBEAT_EXPIRED}),
 *       또는 한 번도 본 적 없음 ({@code reason=NO_WORKER_SEEN})</li>
 * </ul>
 * DOWN 은 쓰지 않는다. 이유는 {@link OpsHealth#DEGRADED} 참고.
 */
@Component("aiWorkerHealthIndicator")
public class AiWorkerHealthIndicator extends AbstractHealthIndicator {

    private final WorkerPresence presence;
    private final OpsProperties ops;

    public AiWorkerHealthIndicator(WorkerPresence presence, OpsProperties ops) {
        super("AI Worker 상태 확인 실패");
        this.presence = presence;
        this.ops = ops;
    }

    @Override
    protected void doHealthCheck(Health.Builder builder) {
        List<WorkerSeen> workers = presence.list();
        long alive = workers.stream().filter(WorkerSeen::alive).count();

        builder.withDetail("aliveWorkers", alive)
                .withDetail("staleAfterSeconds", ops.workerStaleAfter().toSeconds())
                .withDetail("workers", workers.stream().map(w -> Map.of(
                        "workerId", w.workerId(),
                        "lastSeenAt", w.lastSeenAt().toString(),
                        "ageSeconds", w.ageSeconds(),
                        "lastAction", w.lastAction(),
                        "alive", w.alive())).toList());

        if (alive > 0) {
            builder.up();
        } else {
            builder.status(OpsHealth.DEGRADED)
                    .withDetail("reason", workers.isEmpty() ? "NO_WORKER_SEEN" : "WORKER_HEARTBEAT_EXPIRED");
        }
    }
}
