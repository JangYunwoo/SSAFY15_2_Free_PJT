package com.ssafy.seoulisland.ops;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.concurrent.TimeUnit;

import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.generation.JobStatus;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;

/**
 * 생성 성공률·실패율·처리 시간 요약.
 *
 * <p><b>새로 세지 않는다.</b> 7단계 {@code GenerationObservability} 가 이미 남기는
 * {@code generation.job.transition}(상태별 전이 수)과 {@code generation.job.duration}(접수~종료 시간)을
 * 읽어 비율만 계산한다. 그래서 값은 이 백엔드 프로세스가 뜬 뒤의 누적이다. 기간을 정한 집계나
 * 퍼널은 베타 분석 집계 쪽을 쓴다.
 */
@Component
public class GenerationStats {

    static final String TRANSITION = "generation.job.transition";
    static final String DURATION = "generation.job.duration";

    /**
     * @param succeeded   성공 종료 수
     * @param failed      실패 종료 수 (검사 탈락 포함)
     * @param timedOut    임대 만료로 끝난 수
     * @param cancelled   취소 수
     * @param successRate 성공 / (성공 + 실패 + 타임아웃). 끝난 것이 없으면 {@code null}
     * @param failureRate (실패 + 타임아웃) / 같은 분모. 취소는 사용자 선택이라 넣지 않는다
     * @param successMeanMs 성공 작업의 평균 처리 시간(대기 포함). 없으면 {@code null}
     * @param successMaxMs  최근 성공 작업의 최대 처리 시간 (Micrometer 의 감쇠 최대값)
     */
    public record Summary(long succeeded, long failed, long timedOut, long cancelled,
            Double successRate, Double failureRate, Double successMeanMs, Double successMaxMs) {
    }

    private final MeterRegistry meters;

    public GenerationStats(MeterRegistry meters) {
        this.meters = meters;
    }

    public Summary summary() {
        long succeeded = transitions(JobStatus.SUCCEEDED);
        long failed = transitions(JobStatus.FAILED);
        long timedOut = transitions(JobStatus.TIMEOUT);
        long cancelled = transitions(JobStatus.CANCELLED);
        long finished = succeeded + failed + timedOut;

        Timer success = meters.find(DURATION).tag("status", JobStatus.SUCCEEDED.name()).timer();
        boolean timed = success != null && success.count() > 0;
        return new Summary(succeeded, failed, timedOut, cancelled,
                rate(succeeded, finished), rate(failed + timedOut, finished),
                timed ? round(success.mean(TimeUnit.MILLISECONDS)) : null,
                timed ? round(success.max(TimeUnit.MILLISECONDS)) : null);
    }

    private long transitions(JobStatus status) {
        return (long) meters.find(TRANSITION).tag("status", status.name()).counters().stream()
                .mapToDouble(Counter::count).sum();
    }

    private static Double rate(long numerator, long denominator) {
        if (denominator <= 0) {
            return null;
        }
        return BigDecimal.valueOf(numerator)
                .divide(BigDecimal.valueOf(denominator), 4, RoundingMode.HALF_UP).doubleValue();
    }

    private static Double round(double value) {
        return BigDecimal.valueOf(value).setScale(1, RoundingMode.HALF_UP).doubleValue();
    }
}
