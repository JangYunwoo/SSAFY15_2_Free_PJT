package com.ssafy.seoulisland.analytics;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.analytics.AnalyticsDtos.DurationStats;
import com.ssafy.seoulisland.analytics.AnalyticsDtos.FailureBreakdown;
import com.ssafy.seoulisland.analytics.AnalyticsDtos.Funnel;
import com.ssafy.seoulisland.analytics.AnalyticsDtos.FunnelReport;
import com.ssafy.seoulisland.analytics.AnalyticsDtos.StageStats;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/**
 * 운영용 퍼널·실패 집계.
 *
 * <p>두 가지 관점을 함께 낸다.
 * <ul>
 *   <li><b>퍼널(코호트)</b> — 기간 안에 생성을 시작한 작업이 저장·운전까지 몇 개나 갔나.
 *       뒤 단계는 기간 밖에 일어났어도 센다. 같은 작업 id 라도 <b>시작한 사람과 같은
 *       익명 식별자</b>의 이벤트만 센다. 클라이언트가 남의 작업 id 를 끼워 넣어도 전환율이
 *       오르지 않는다.</li>
 *   <li><b>단계 통계</b> — 기간 안에 일어난 이벤트 수·성공률·실패율·처리 시간. 재시도도
 *       각각 한 번의 시도로 센다.</li>
 * </ul>
 *
 * <p>같은 집계를 psql 에서 직접 돌릴 수 있도록 쿼리를 {@code docs/analytics/BETA_ANALYTICS.md} 에도 적어 둔다.
 */
@Service
public class AnalyticsReportService {

    static final Duration DEFAULT_RANGE = Duration.ofDays(7);
    static final Duration MAX_RANGE = Duration.ofDays(92);

    private static final String FUNNEL_SQL = """
            WITH cohort AS (
                SELECT DISTINCT job_id, actor_hash
                  FROM analytics_events
                 WHERE event_name = 'generation_started'
                   AND job_id IS NOT NULL
                   AND occurred_at >= ? AND occurred_at < ?)
            SELECT e.event_name, COUNT(DISTINCT e.job_id) AS jobs
              FROM analytics_events e
              JOIN cohort c ON c.job_id = e.job_id AND c.actor_hash = e.actor_hash
             GROUP BY e.event_name
            """;

    private static final String STAGE_SQL = """
            SELECT event_name,
                   (job_id IS NULL) AS before_job,
                   COUNT(*) AS events,
                   COUNT(duration_ms) AS timed,
                   AVG(duration_ms)::float8 AS avg_ms,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_ms) AS p50_ms,
                   percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) AS p95_ms,
                   MAX(duration_ms) AS max_ms
              FROM analytics_events
             WHERE occurred_at >= ? AND occurred_at < ?
             GROUP BY event_name, (job_id IS NULL)
            """;

    private static final String FAILURE_SQL = """
            SELECT stage, event_name, failure_code, (job_id IS NULL) AS before_job,
                   COUNT(*) AS events, COUNT(DISTINCT job_id) AS jobs
              FROM analytics_events
             WHERE failure_code IS NOT NULL
               AND occurred_at >= ? AND occurred_at < ?
             GROUP BY stage, event_name, failure_code, (job_id IS NULL)
             ORDER BY events DESC, stage, failure_code
            """;

    private final JdbcTemplate jdbc;

    public AnalyticsReportService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public FunnelReport report(Instant from, Instant to) {
        Instant end = to == null ? Instant.now() : to;
        Instant start = from == null ? end.minus(DEFAULT_RANGE) : from;
        if (!start.isBefore(end)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "from 은 to 보다 앞이어야 합니다.",
                    "from", start, "to", end);
        }
        if (Duration.between(start, end).compareTo(MAX_RANGE) > 0) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "조회 기간은 92일 이내여야 합니다.",
                    "from", start, "to", end);
        }
        OffsetDateTime a = OffsetDateTime.ofInstant(start, ZoneOffset.UTC);
        OffsetDateTime b = OffsetDateTime.ofInstant(end, ZoneOffset.UTC);
        return new FunnelReport(start, end, funnel(a, b), stages(a, b), failures(a, b));
    }

    // --- 퍼널 ---------------------------------------------------------------

    private Funnel funnel(OffsetDateTime from, OffsetDateTime to) {
        Map<String, Long> jobs = new HashMap<>();
        jdbc.query(FUNNEL_SQL, rs -> {
            jobs.put(rs.getString("event_name"), rs.getLong("jobs"));
        }, from, to);
        long started = jobs.getOrDefault(AnalyticsEventName.GENERATION_STARTED.wireName(), 0L);
        long succeeded = jobs.getOrDefault(AnalyticsEventName.GENERATION_SUCCEEDED.wireName(), 0L);
        long saveStarted = jobs.getOrDefault(AnalyticsEventName.VEHICLE_SAVE_STARTED.wireName(), 0L);
        long saved = jobs.getOrDefault(AnalyticsEventName.VEHICLE_SAVED.wireName(), 0L);
        long drove = jobs.getOrDefault(AnalyticsEventName.VEHICLE_DRIVE_STARTED.wireName(), 0L);
        return new Funnel(started, succeeded, saveStarted, saved, drove,
                rate(succeeded, started),
                rate(saveStarted, succeeded),
                rate(saved, saveStarted),
                rate(drove, saved),
                rate(drove, started));
    }

    // --- 단계 통계 ----------------------------------------------------------

    private record Row(long events, DurationStats durations) {
    }

    private List<StageStats> stages(OffsetDateTime from, OffsetDateTime to) {
        // (이벤트 이름, 작업 전 거절 여부) -> 행
        Map<AnalyticsEventName, Row> withJob = new EnumMap<>(AnalyticsEventName.class);
        Map<AnalyticsEventName, Row> beforeJob = new EnumMap<>(AnalyticsEventName.class);
        jdbc.query(STAGE_SQL, rs -> {
            AnalyticsEventName name = AnalyticsEventName.fromWire(rs.getString("event_name"));
            if (name == null) {
                return;
            }
            Row row = new Row(rs.getLong("events"), durations(rs));
            (rs.getBoolean("before_job") ? beforeJob : withJob).put(name, row);
        }, from, to);

        List<StageStats> stages = new ArrayList<>();
        stages.add(stage(AnalyticsStage.GENERATION,
                withJob.get(AnalyticsEventName.GENERATION_STARTED),
                withJob.get(AnalyticsEventName.GENERATION_SUCCEEDED),
                withJob.get(AnalyticsEventName.GENERATION_FAILED),
                beforeJob.get(AnalyticsEventName.GENERATION_FAILED)));
        stages.add(stage(AnalyticsStage.SAVE,
                withJob.get(AnalyticsEventName.VEHICLE_SAVE_STARTED),
                withJob.get(AnalyticsEventName.VEHICLE_SAVED),
                withJob.get(AnalyticsEventName.VEHICLE_SAVE_FAILED),
                null));
        Row drive = withJob.get(AnalyticsEventName.VEHICLE_DRIVE_STARTED);
        stages.add(stage(AnalyticsStage.DRIVE, drive, drive, null, null));
        return stages;
    }

    private static StageStats stage(AnalyticsStage stage, Row started, Row succeeded, Row failed, Row rejected) {
        long ok = events(succeeded);
        long bad = events(failed);
        return new StageStats(stage, events(started), ok, bad, events(rejected),
                rate(ok, ok + bad), rate(bad, ok + bad),
                succeeded == null ? DurationStats.empty() : succeeded.durations(),
                failed == null ? DurationStats.empty() : failed.durations());
    }

    private static long events(Row row) {
        return row == null ? 0 : row.events();
    }

    private static DurationStats durations(ResultSet rs) throws SQLException {
        long timed = rs.getLong("timed");
        if (timed == 0) {
            return DurationStats.empty();
        }
        return new DurationStats(timed,
                round(rs.getDouble("avg_ms")),
                round(rs.getDouble("p50_ms")),
                round(rs.getDouble("p95_ms")),
                rs.getLong("max_ms"));
    }

    // --- 실패 --------------------------------------------------------------

    private List<FailureBreakdown> failures(OffsetDateTime from, OffsetDateTime to) {
        return jdbc.query(FAILURE_SQL, (rs, i) -> new FailureBreakdown(
                AnalyticsStage.valueOf(rs.getString("stage")),
                rs.getString("event_name"),
                rs.getString("failure_code"),
                rs.getBoolean("before_job"),
                rs.getLong("events"),
                rs.getLong("jobs")), from, to);
    }

    // --- 보조 --------------------------------------------------------------

    static Double rate(long numerator, long denominator) {
        if (denominator <= 0) {
            return null;
        }
        return BigDecimal.valueOf(numerator)
                .divide(BigDecimal.valueOf(denominator), 4, RoundingMode.HALF_UP)
                .doubleValue();
    }

    private static Double round(double value) {
        return BigDecimal.valueOf(value).setScale(1, RoundingMode.HALF_UP).doubleValue();
    }
}
