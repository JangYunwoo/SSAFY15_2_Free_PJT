package com.ssafy.seoulisland.analytics;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 분석 이벤트 한 줄 쓰기.
 *
 * <p>항상 <b>자기 트랜잭션</b>({@code REQUIRES_NEW})에서 쓴다. 기록이 실패해도 차량 생성·저장
 * 트랜잭션이 함께 롤백되지 않게 하기 위해서다. 호출은 {@link AnalyticsRecorder} 만 한다.
 *
 * <p>중복은 {@code ON CONFLICT DO NOTHING} 으로 막는다. 대상 제약을 적지 않아
 * {@code dedup_key} · {@code client_event_id} · {@code event_id} 어느 쪽이 겹쳐도 조용히 건너뛴다.
 * 먼저 조회하고 넣는 방식은 동시에 들어온 두 요청이 둘 다 "없음"을 보고 둘 다 넣는다.
 */
@Component
public class AnalyticsEventWriter {

    private static final String INSERT = """
            INSERT INTO analytics_events
                (event_id, event_name, source, stage, actor_hash, job_id, duration_ms,
                 failure_code, dedup_key, client_event_id, occurred_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT DO NOTHING
            """;

    private final JdbcTemplate jdbc;

    public AnalyticsEventWriter(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** @return 새로 저장했으면 {@code true}, 이미 있는 사건이라 건너뛰었으면 {@code false} */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean insert(AnalyticsEvent event) {
        Long duration = event.durationMs() != null ? event.durationMs() : measure(event);
        int rows = jdbc.update(INSERT,
                event.eventId(),
                event.name().wireName(),
                event.source().name(),
                event.stage().name(),
                event.actorHash(),
                event.jobId(),
                duration,
                event.failureCode(),
                event.dedupKey(),
                event.clientEventId(),
                utc(event.occurredAt()));
        return rows == 1;
    }

    /** 앞선 이벤트부터 지금까지. 앞선 이벤트도 대체 시작 시각도 없으면 잴 수 없다({@code null}). */
    private Long measure(AnalyticsEvent event) {
        if (event.durationFromKey() == null) {
            return null;
        }
        List<OffsetDateTime> found = jdbc.query(
                "SELECT occurred_at FROM analytics_events WHERE dedup_key = ?",
                (rs, i) -> rs.getObject(1, OffsetDateTime.class),
                event.durationFromKey());
        Instant start = found.isEmpty() ? event.fallbackStart() : found.get(0).toInstant();
        if (start == null) {
            return null;
        }
        return Math.max(0L, Duration.between(start, event.occurredAt()).toMillis());
    }

    private static OffsetDateTime utc(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
