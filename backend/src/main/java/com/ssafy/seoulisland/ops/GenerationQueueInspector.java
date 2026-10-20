package com.ssafy.seoulisland.ops;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 생성 대기열 상태와 멈춘 작업 탐지.
 *
 * <p>여기서는 <b>보기만 한다</b>. 임대가 끊긴 작업을 되돌리는 일은 {@code GenerationJobRecovery} 가
 * 이미 한다. 이 클래스가 찾는 것은 "그 회수로도 풀리지 않은 것"이다.
 * <ul>
 *   <li><b>밀린 대기</b> — QUEUED 로 {@code app.ops.queue-stale-after} 넘게 기다림.
 *       worker 가 없거나 모두 바쁘다는 뜻이다.</li>
 *   <li><b>멈춘 실행</b> — 실행 중인데 마지막 heartbeat 가 {@code app.ops.running-stale-after}
 *       넘게 없거나, 임대가 만료된 지 회수 주기보다 훨씬 지났는데도 남아 있음.
 *       회수 스케줄러가 돌지 않는다는 뜻이다.</li>
 * </ul>
 */
@Component
public class GenerationQueueInspector {

    /** 회수 스케줄러(15초 주기)가 정상이면 만료된 임대는 이 안에 정리된다. */
    static final Duration LEASE_RECOVERY_GRACE = Duration.ofMinutes(2);

    /** 응답·로그에 싣는 작업 id 수 상한. 수만 건이 밀려도 응답이 커지지 않게 한다. */
    static final int SAMPLE_LIMIT = 20;

    private static final String RUNNING = "'PREPROCESSING', 'GENERATING', 'STYLING', 'OPTIMIZING', 'VALIDATING'";

    private static final String COUNTS_SQL = """
            SELECT count(*) FILTER (WHERE status = 'QUEUED') AS queued,
                   count(*) FILTER (WHERE status IN (%s)) AS running,
                   min(created_at) FILTER (WHERE status = 'QUEUED') AS oldest_queued
              FROM generation_jobs
             WHERE status IN ('QUEUED', %s)
            """.formatted(RUNNING, RUNNING);

    private static final String STALE_QUEUED_SQL = """
            SELECT id FROM generation_jobs
             WHERE status = 'QUEUED' AND created_at < ?
             ORDER BY created_at
             LIMIT %d
            """.formatted(SAMPLE_LIMIT);

    private static final String STALE_QUEUED_COUNT_SQL = """
            SELECT count(*) FROM generation_jobs WHERE status = 'QUEUED' AND created_at < ?
            """;

    private static final String STUCK_RUNNING_WHERE = """
             WHERE status IN (%s)
               AND (COALESCE(heartbeat_at, started_at, created_at) < ?
                    OR lease_expires_at < ?)
            """.formatted(RUNNING);

    private static final String STUCK_RUNNING_SQL = "SELECT id FROM generation_jobs" + STUCK_RUNNING_WHERE
            + " ORDER BY created_at LIMIT " + SAMPLE_LIMIT;

    private static final String STUCK_RUNNING_COUNT_SQL = "SELECT count(*) FROM generation_jobs" + STUCK_RUNNING_WHERE;

    /**
     * @param oldestQueuedAgeSeconds 가장 오래 기다린 QUEUED 작업의 대기 시간. 대기열이 비면 {@code null}
     * @param staleQueuedJobIds      밀린 대기 작업 중 오래된 순 최대 20개
     * @param stuckRunningJobIds     멈춘 실행 작업 중 오래된 순 최대 20개
     */
    public record QueueSnapshot(
            Instant checkedAt,
            long queued,
            long running,
            Long oldestQueuedAgeSeconds,
            long staleQueued,
            long stuckRunning,
            List<UUID> staleQueuedJobIds,
            List<UUID> stuckRunningJobIds) {

        public boolean healthy() {
            return staleQueued == 0 && stuckRunning == 0;
        }
    }

    private final JdbcTemplate jdbc;
    private final OpsProperties ops;
    private final Clock clock;

    @Autowired
    public GenerationQueueInspector(JdbcTemplate jdbc, OpsProperties ops) {
        this(jdbc, ops, Clock.systemUTC());
    }

    GenerationQueueInspector(JdbcTemplate jdbc, OpsProperties ops, Clock clock) {
        this.jdbc = jdbc;
        this.ops = ops;
        this.clock = clock;
    }

    public QueueSnapshot inspect() {
        Instant now = clock.instant();
        long[] counts = new long[2];
        Instant[] oldest = new Instant[1];
        jdbc.query(COUNTS_SQL, rs -> {
            counts[0] = rs.getLong("queued");
            counts[1] = rs.getLong("running");
            OffsetDateTime value = rs.getObject("oldest_queued", OffsetDateTime.class);
            oldest[0] = value == null ? null : value.toInstant();
        });

        OffsetDateTime queuedCutoff = utc(now.minus(ops.queueStaleAfter()));
        OffsetDateTime heartbeatCutoff = utc(now.minus(ops.runningStaleAfter()));
        OffsetDateTime leaseCutoff = utc(now.minus(LEASE_RECOVERY_GRACE));

        long staleQueued = count(STALE_QUEUED_COUNT_SQL, queuedCutoff);
        long stuckRunning = count(STUCK_RUNNING_COUNT_SQL, heartbeatCutoff, leaseCutoff);
        List<UUID> staleQueuedIds = staleQueued == 0 ? List.of() : ids(STALE_QUEUED_SQL, queuedCutoff);
        List<UUID> stuckRunningIds = stuckRunning == 0 ? List.of()
                : ids(STUCK_RUNNING_SQL, heartbeatCutoff, leaseCutoff);

        return new QueueSnapshot(now, counts[0], counts[1],
                oldest[0] == null ? null : Math.max(0, Duration.between(oldest[0], now).toSeconds()),
                staleQueued, stuckRunning, staleQueuedIds, stuckRunningIds);
    }

    private long count(String sql, Object... args) {
        Long value = jdbc.queryForObject(sql, Long.class, args);
        return value == null ? 0 : value;
    }

    private List<UUID> ids(String sql, Object... args) {
        return jdbc.query(sql, (rs, i) -> rs.getObject("id", UUID.class), args);
    }

    private static OffsetDateTime utc(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
