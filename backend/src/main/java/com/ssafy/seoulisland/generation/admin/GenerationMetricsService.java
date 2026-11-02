package com.ssafy.seoulisland.generation.admin;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.config.GenerationProperties;

/**
 * 프로필별 생성 지표 (8번 5단계). 관리자 운영 상태 · AI 생성 탭에 보인다.
 *
 * <ul>
 *   <li>최근 {@code hours} 시간에 만든 작업: 수 · 성공 · 실패 · 시간 초과 · 취소, 실패율 · 재시도율.</li>
 *   <li>걸린 시간(성공만): 접수→끝(대기 포함, 사용자 체감) 평균 · p95, 실행(시작→끝) 평균 · p95.</li>
 *   <li>지금 대기열: 대기 · 실행 중 · 가장 오래 기다린 시간.</li>
 *   <li>GPU 대기열 상한 제안: GPU 를 쓰는 프로필의 실행 p95 로 "기다릴 만한 시간" 안에 처리할 수 있는 건수.</li>
 * </ul>
 *
 * <p>GPU 메모리는 서버가 알 수 없다 (worker 가 보고하지 않음). 숫자는 모두 DB 의 작업 행에서 계산한다 —
 * 서버를 다시 켜도 사라지지 않는다.
 */
@Service
public class GenerationMetricsService {

    /** 사용자가 "기다릴 만하다"고 볼 GPU 대기 시간 (상한 제안의 기준) */
    static final Duration ACCEPTABLE_WAIT = Duration.ofMinutes(10);

    static final int MAX_HOURS = 24 * 30;

    private final JdbcClient db;
    private final GenerationProperties generation;

    public GenerationMetricsService(JdbcClient db, GenerationProperties generation) {
        this.db = db;
        this.generation = generation;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> metrics(Integer hours, Instant now) {
        int window = hours == null ? 24 : Math.max(1, Math.min(MAX_HOURS, hours));
        Instant since = now.minus(Duration.ofHours(window));

        Map<String, Map<String, Object>> byProfile = new LinkedHashMap<>();
        db.sql("SELECT code, name, kind, output_kind FROM generation_profiles ORDER BY code").query().listOfRows()
                .forEach(row -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("profile", row.get("code"));
                    m.put("name", row.get("name"));
                    m.put("kind", row.get("kind"));
                    m.put("outputKind", row.get("output_kind"));
                    byProfile.put((String) row.get("code"), m);
                });

        db.sql("""
                SELECT COALESCE(profile_code, '-') AS profile,
                       count(*) AS total,
                       count(*) FILTER (WHERE status = 'SUCCEEDED') AS succeeded,
                       count(*) FILTER (WHERE status = 'FAILED') AS failed,
                       count(*) FILTER (WHERE status = 'TIMEOUT') AS timed_out,
                       count(*) FILTER (WHERE status = 'CANCELLED') AS cancelled,
                       count(*) FILTER (WHERE attempt_count > 0 OR user_retry_count > 0) AS retried,
                       avg(EXTRACT(EPOCH FROM (finished_at - created_at))) FILTER (WHERE status = 'SUCCEEDED') AS avg_total,
                       percentile_cont(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (finished_at - created_at)))
                           FILTER (WHERE status = 'SUCCEEDED') AS p95_total,
                       avg(EXTRACT(EPOCH FROM (finished_at - started_at))) FILTER (WHERE status = 'SUCCEEDED') AS avg_run,
                       percentile_cont(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (finished_at - started_at)))
                           FILTER (WHERE status = 'SUCCEEDED' AND started_at IS NOT NULL) AS p95_run
                  FROM generation_jobs
                 WHERE created_at >= ?
                 GROUP BY 1
                """).param(Timestamp.from(since)).query().listOfRows().forEach(row -> {
                    Map<String, Object> m = byProfile.computeIfAbsent((String) row.get("profile"),
                            code -> new LinkedHashMap<>(Map.of("profile", code)));
                    long total = number(row.get("total"));
                    long succeeded = number(row.get("succeeded"));
                    long failed = number(row.get("failed"));
                    long timedOut = number(row.get("timed_out"));
                    long cancelled = number(row.get("cancelled"));
                    long finishedNotCancelled = succeeded + failed + timedOut;
                    m.put("total", total);
                    m.put("succeeded", succeeded);
                    m.put("failed", failed);
                    m.put("timedOut", timedOut);
                    m.put("cancelled", cancelled);
                    m.put("failureRate", ratio(failed + timedOut, finishedNotCancelled));
                    m.put("retryRate", ratio(number(row.get("retried")), total));
                    m.put("avgTotalSeconds", round(row.get("avg_total")));
                    m.put("p95TotalSeconds", round(row.get("p95_total")));
                    m.put("avgRunSeconds", round(row.get("avg_run")));
                    m.put("p95RunSeconds", round(row.get("p95_run")));
                });

        // AI 가 만든 모양이 검사에서 떨어져 기본 차 모양(템플릿)에 그림 색만 입혀 대신 준 작업 — 성공으로 세지만 따로 본다
        db.sql("""
                SELECT COALESCE(j.profile_code, '-') AS profile,
                       count(*) FILTER (WHERE COALESCE(a.generation_metadata_json -> 'generation' ->> 'fallbackUsed', 'false') = 'true') AS fallback
                  FROM generation_jobs j JOIN generated_assets a ON a.generation_job_id = j.id
                 WHERE j.created_at >= ? AND j.status = 'SUCCEEDED'
                 GROUP BY 1
                """).param(Timestamp.from(since)).query().listOfRows().forEach(row -> {
                    Map<String, Object> m = byProfile.computeIfAbsent((String) row.get("profile"),
                            code -> new LinkedHashMap<>(Map.of("profile", code)));
                    long fallback = number(row.get("fallback"));
                    long succeeded = m.get("succeeded") instanceof Number n ? n.longValue() : 0;
                    m.put("fallbackUsed", fallback);
                    m.put("fallbackRate", ratio(fallback, succeeded));
                });

        db.sql("""
                SELECT COALESCE(profile_code, '-') AS profile,
                       count(*) FILTER (WHERE status = 'QUEUED') AS queued,
                       count(*) FILTER (WHERE status <> 'QUEUED') AS running,
                       min(created_at) FILTER (WHERE status = 'QUEUED') AS oldest_queued
                  FROM generation_jobs
                 WHERE status IN ('QUEUED', 'PREPROCESSING', 'GENERATING', 'STYLING', 'OPTIMIZING', 'VALIDATING')
                 GROUP BY 1
                """).query().listOfRows().forEach(row -> {
                    Map<String, Object> m = byProfile.computeIfAbsent((String) row.get("profile"),
                            code -> new LinkedHashMap<>(Map.of("profile", code)));
                    m.put("queued", number(row.get("queued")));
                    m.put("running", number(row.get("running")));
                    Object oldest = row.get("oldest_queued");
                    m.put("oldestQueuedSeconds", oldest == null ? null
                            : Math.max(0, Duration.between(instant(oldest), now).toSeconds()));
                });

        List<Map<String, Object>> profiles = new ArrayList<>(byProfile.values());
        profiles.forEach(m -> {
            m.putIfAbsent("total", 0L);
            m.putIfAbsent("queued", 0L);
            m.putIfAbsent("running", 0L);
        });

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("windowHours", window);
        out.put("since", since);
        out.put("checkedAt", now);
        out.put("profiles", profiles);
        out.put("queueCapacity", queueCapacity(byProfile));
        out.put("gpuMemory", null);
        out.put("notes", List.of(
                "GPU 메모리는 worker 가 보고하지 않아 비어 있습니다.",
                "걸린 시간은 성공한 작업만 셉니다. 실패율 = (실패 + 시간 초과) / (성공 + 실패 + 시간 초과).",
                "기본 모양으로 대신 준 비율 = AI 모양이 품질 검사에서 떨어져 기본 차 모양에 그림 색만 입힌 성공 / 성공."));
        return out;
    }

    /**
     * GPU 대기열 상한 제안. GPU 를 쓰는 프로필(사진 분석 제외) 중 실행 p95 가 가장 긴 것을 기준으로
     * {@link #ACCEPTABLE_WAIT} 안에 GPU 1장이 처리할 수 있는 건수를 낸다. 실측이 없으면 제안하지 않는다.
     */
    private Map<String, Object> queueCapacity(Map<String, Map<String, Object>> byProfile) {
        Double worstP95 = byProfile.entrySet().stream()
                .filter(e -> !"PHOTO_STYLE_ANALYSIS".equals(e.getKey()))
                .map(e -> e.getValue().get("p95RunSeconds"))
                .filter(Double.class::isInstance).map(Double.class::cast)
                .filter(v -> v > 0)
                .max(Double::compare).orElse(null);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("configuredMaxQueueDepth", generation.maxQueueDepth());
        out.put("acceptableWaitSeconds", ACCEPTABLE_WAIT.toSeconds());
        out.put("gpuJobP95Seconds", worstP95);
        out.put("suggestedMaxQueueDepthPerGpu", worstP95 == null ? null
                : Math.max(1, (long) Math.floor(ACCEPTABLE_WAIT.toSeconds() / worstP95)));
        return out;
    }

    private static long number(Object value) {
        return value == null ? 0 : ((Number) value).longValue();
    }

    private static Double ratio(long part, long whole) {
        return whole == 0 ? null : Math.round(part * 10000.0 / whole) / 10000.0;
    }

    private static Double round(Object value) {
        return value == null ? null : Math.round(((Number) value).doubleValue() * 10.0) / 10.0;
    }

    private static Instant instant(Object value) {
        if (value instanceof Timestamp ts) {
            return ts.toInstant();
        }
        if (value instanceof java.time.OffsetDateTime odt) {
            return odt.toInstant();
        }
        if (value instanceof Instant i) {
            return i;
        }
        throw new IllegalStateException("시각이 아님: " + value);
    }
}
