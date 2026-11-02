package com.ssafy.seoulisland.ops;

import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.ops.GenerationQueueInspector.QueueSnapshot;
import com.ssafy.seoulisland.ops.WorkerPresence.WorkerSeen;

import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;

/**
 * 주기 점검: 멈춘 작업·끊긴 worker 를 찾아 경고 로그를 남기고 게이지를 갱신한다.
 *
 * <p>게이지는 마지막 점검 결과를 읽는다. 메트릭을 읽을 때마다 DB 를 부르지 않기 위해서다.
 * 실시간 값이 필요하면 health({@code /actuator/health/generation})나
 * {@code /api/v1/admin/ops/status} 를 본다.
 *
 * <p>성공률·실패율·처리 시간은 여기서 다시 세지 않는다. 기존 {@code generation.job.transition}·
 * {@code generation.job.duration} 메트릭을 그대로 쓴다 ({@link GenerationStats}).
 *
 * <p>경고 로그는 {@code key=value} 한 줄이다. 외부 수집기는 {@code event=ops_stale_jobs} 나
 * {@code event=ops_worker_down} 으로 알림을 걸면 된다.
 */
@Component
public class OpsMonitor {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    private static final Logger log = LoggerFactory.getLogger("ops.monitor");

    private final GenerationQueueInspector inspector;
    private final WorkerPresence presence;
    private final AtomicReference<QueueSnapshot> lastQueue = new AtomicReference<>();
    private final AtomicReference<List<WorkerSeen>> lastWorkers = new AtomicReference<>(List.of());

    public OpsMonitor(GenerationQueueInspector inspector, WorkerPresence presence, MeterRegistry meters) {
        this.inspector = inspector;
        this.presence = presence;
        register(meters);
    }

    @Scheduled(initialDelayString = "${app.ops.monitor-interval-ms:60000}",
            fixedDelayString = "${app.ops.monitor-interval-ms:60000}")
    public void scheduled() {
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "ops-monitor", this::scheduledNow);
    }

    void scheduledNow() {
        try {
            check();
        } catch (RuntimeException e) {
            // DB 가 죽었을 때도 스케줄러가 멈추면 안 된다. 원인은 readiness(db)가 알린다.
            log.warn("event=ops_check_failed error={}", e.getClass().getSimpleName());
        }
    }

    /** 점검 본체. 테스트가 직접 부른다. */
    public QueueSnapshot check() {
        QueueSnapshot queue = inspector.inspect();
        List<WorkerSeen> workers = presence.list();
        lastQueue.set(queue);
        lastWorkers.set(workers);

        if (queue.staleQueued() > 0 || queue.stuckRunning() > 0) {
            log.warn("event=ops_stale_jobs staleQueued={} stuckRunning={} oldestQueuedAgeSeconds={} "
                    + "staleQueuedJobIds={} stuckRunningJobIds={}",
                    queue.staleQueued(), queue.stuckRunning(),
                    queue.oldestQueuedAgeSeconds() == null ? "-" : queue.oldestQueuedAgeSeconds(),
                    queue.staleQueuedJobIds(), queue.stuckRunningJobIds());
        }
        boolean anyAlive = workers.stream().anyMatch(WorkerSeen::alive);
        // 대기 작업이 있는데 받아 갈 worker 가 없을 때만 경고한다. 한가한 밤에 worker 를 꺼 둔 것은 장애가 아니다.
        if (!anyAlive && queue.queued() > 0) {
            log.warn("event=ops_worker_down queued={} knownWorkers={} lastSeenAgeSeconds={}",
                    queue.queued(), workers.size(),
                    workers.isEmpty() ? "-" : workers.get(0).ageSeconds());
        }
        return queue;
    }

    private void register(MeterRegistry meters) {
        Gauge.builder("generation.queue.depth", this, m -> queueValue(QueueSnapshot::queued))
                .description("대기 중(QUEUED) 작업 수").register(meters);
        Gauge.builder("generation.jobs.running", this, m -> queueValue(QueueSnapshot::running))
                .description("실행 중 작업 수").register(meters);
        Gauge.builder("generation.queue.oldest.age", this, m -> {
            QueueSnapshot q = lastQueue.get();
            return q == null || q.oldestQueuedAgeSeconds() == null ? 0 : q.oldestQueuedAgeSeconds();
        }).baseUnit("seconds").description("가장 오래 기다린 대기 작업의 대기 시간").register(meters);
        Gauge.builder("generation.jobs.stale", this, m -> queueValue(QueueSnapshot::staleQueued))
                .tag("kind", "queued").description("기준보다 오래 기다린 대기 작업 수").register(meters);
        Gauge.builder("generation.jobs.stale", this, m -> queueValue(QueueSnapshot::stuckRunning))
                .tag("kind", "running").description("heartbeat 가 끊긴 채 남은 실행 작업 수").register(meters);
        Gauge.builder("ai.worker.alive", this, m -> lastWorkers.get().stream().filter(WorkerSeen::alive).count())
                .description("최근 활동한 AI Worker 수").register(meters);
    }

    private double queueValue(java.util.function.ToLongFunction<QueueSnapshot> pick) {
        QueueSnapshot q = lastQueue.get();
        return q == null ? Double.NaN : pick.applyAsLong(q);
    }
}
