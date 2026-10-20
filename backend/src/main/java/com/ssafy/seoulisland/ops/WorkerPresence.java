package com.ssafy.seoulisland.ops;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * AI Worker 생존 신호 기록·조회 ({@code worker_heartbeats}).
 *
 * <p>worker 가 내부 API 를 부를 때마다 마지막 활동 시각을 남긴다. 작업이 없을 때의 claim 도
 * 살아 있다는 신호다. 대기 중인 worker 와 죽은 worker 를 가르는 유일한 근거가 이것이다.
 *
 * <p><b>기록 실패가 작업 처리를 막지 않는다.</b> 관측 데이터 한 줄 때문에 worker 의 claim 이
 * 실패하면 안 되므로 예외를 삼키고 경고만 남긴다. 작업 트랜잭션과도 섞지 않는다.
 *
 * <p>할 일이 없는 worker 는 몇 초마다 claim 을 부른다. 그때마다 쓰면 의미 없는 쓰기가 쌓이므로
 * 같은 worker 의 IDLE 은 {@link #IDLE_WRITE_INTERVAL} 에 한 번만 쓴다. 작업 보고는 매번 쓴다.
 */
@Component
public class WorkerPresence {

    /** 작업 없이 claim 만 반복할 때 DB 에 쓰는 최소 간격. 생존 판정 기준(기본 2분)보다 충분히 짧다. */
    static final Duration IDLE_WRITE_INTERVAL = Duration.ofSeconds(15);

    private static final Logger log = LoggerFactory.getLogger("ops.worker");

    private static final String UPSERT_SQL = """
            INSERT INTO worker_heartbeats (worker_id, last_seen_at, last_action, current_job_id)
            VALUES (?, ?, ?, ?)
            ON CONFLICT (worker_id) DO UPDATE
               SET last_seen_at = GREATEST(worker_heartbeats.last_seen_at, EXCLUDED.last_seen_at),
                   last_action = EXCLUDED.last_action,
                   current_job_id = EXCLUDED.current_job_id
            """;

    private static final String LIST_SQL = """
            SELECT worker_id, first_seen_at, last_seen_at, last_action, current_job_id
              FROM worker_heartbeats
             ORDER BY last_seen_at DESC
             LIMIT 50
            """;

    /** worker 가 무엇을 하다가 마지막으로 보였나. */
    public enum Action { CLAIM, IDLE, HEARTBEAT, COMPLETE, FAIL }

    /**
     * @param ageSeconds 지금으로부터 마지막 활동까지 초
     * @param alive      {@code app.ops.worker-stale-after} 안에 활동했나
     */
    public record WorkerSeen(String workerId, Instant firstSeenAt, Instant lastSeenAt, String lastAction,
            UUID currentJobId, long ageSeconds, boolean alive) {
    }

    private final JdbcTemplate jdbc;
    private final OpsProperties ops;
    private final Clock clock;
    private final Map<String, Instant> lastIdleWrite = new ConcurrentHashMap<>();

    @Autowired
    public WorkerPresence(JdbcTemplate jdbc, OpsProperties ops) {
        this(jdbc, ops, Clock.systemUTC());
    }

    WorkerPresence(JdbcTemplate jdbc, OpsProperties ops, Clock clock) {
        this.jdbc = jdbc;
        this.ops = ops;
        this.clock = clock;
    }

    /** 활동 기록. 실패해도 예외를 던지지 않는다. */
    public void seen(String workerId, Action action, UUID jobId) {
        if (workerId == null || workerId.isBlank()) {
            return;
        }
        Instant now = clock.instant();
        if (action == Action.IDLE) {
            Instant last = lastIdleWrite.get(workerId);
            if (last != null && Duration.between(last, now).compareTo(IDLE_WRITE_INTERVAL) < 0) {
                return;
            }
            lastIdleWrite.put(workerId, now);
        } else {
            lastIdleWrite.remove(workerId);
        }
        try {
            jdbc.update(UPSERT_SQL, workerId, OffsetDateTime.ofInstant(now, ZoneOffset.UTC),
                    action.name(), action == Action.IDLE ? null : jobId);
        } catch (RuntimeException e) {
            log.warn("event=worker_heartbeat_dropped worker={} action={} error={}",
                    workerId, action, e.getClass().getSimpleName());
        }
    }

    /** 최근에 본 worker 들. 가장 최근 활동 순. */
    public List<WorkerSeen> list() {
        Instant now = clock.instant();
        return jdbc.query(LIST_SQL, (rs, i) -> {
            Instant last = rs.getObject("last_seen_at", OffsetDateTime.class).toInstant();
            long age = Math.max(0, Duration.between(last, now).toSeconds());
            return new WorkerSeen(
                    rs.getString("worker_id"),
                    rs.getObject("first_seen_at", OffsetDateTime.class).toInstant(),
                    last,
                    rs.getString("last_action"),
                    rs.getObject("current_job_id", UUID.class),
                    age,
                    Duration.between(last, now).compareTo(ops.workerStaleAfter()) <= 0);
        });
    }
}
