package com.ssafy.seoulisland.generation.ops;

import java.time.Duration;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.generation.JobStatus;
import com.ssafy.seoulisland.global.request.RequestId;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;

/**
 * 생성 파이프라인의 운영 관측.
 *
 * <p>장애가 났을 때 알아야 하는 것은 두 가지다. "지금 얼마나 깨지고 있나"(메트릭)와
 * "이 사용자의 이 작업에 무슨 일이 있었나"(로그). 둘을 한 곳에서 만들어 이름이 어긋나지
 * 않게 한다.
 *
 * <p>로그는 한 줄에 {@code key=value} 로 적는다. 사람이 읽을 수 있으면서 {@code grep}
 * 과 로그 수집기 양쪽에서 걸린다. {@code requestId} 를 같이 적어 사용자가 들고 온
 * 오류 응답의 {@code requestId} 로 서버 로그를 바로 찾을 수 있게 한다.
 *
 * <p><b>비밀은 절대 적지 않는다.</b> 임대 토큰과 worker secret 은 여기에 들어오지 않고,
 * worker 는 {@code workerId} 로만 식별한다.
 */
@Component
public class GenerationObservability {

    private static final Logger log = LoggerFactory.getLogger("generation.ops");

    private final MeterRegistry meters;

    public GenerationObservability(MeterRegistry meters) {
        this.meters = meters;
    }

    @EventListener
    public void on(GenerationJobEvent event) {
        record(event);
        write(event);
    }

    private void record(GenerationJobEvent event) {
        Counter.builder("generation.job.transition")
                .tag("status", event.status().name())
                .tag("reason", event.reason() == null ? "none" : event.reason())
                .description("생성 작업 상태 전이 횟수")
                .register(meters)
                .increment();

        if (event.duration() != null) {
            Timer.builder("generation.job.duration")
                    .tag("status", event.status().name())
                    .description("작업 접수부터 종료까지 걸린 시간")
                    .register(meters)
                    .record(event.duration().toMillis(), TimeUnit.MILLISECONDS);
        }
    }

    private void write(GenerationJobEvent event) {
        String line = ("event=job_%s jobId=%s status=%s worker=%s reason=%s stage=%s attempt=%s"
                + " retryInMs=%s durationMs=%s requestId=%s").formatted(
                event.retryDelay() != null ? "retry_scheduled" : event.status().name().toLowerCase(),
                event.jobId(),
                event.status(),
                event.workerId() == null ? "-" : event.workerId(),
                event.reason() == null ? "-" : event.reason(),
                event.stage() == null ? "-" : event.stage(),
                event.attemptCount() == null ? "-" : event.attemptCount(),
                event.retryDelay() == null ? "-" : event.retryDelay().toMillis(),
                event.duration() == null ? "-" : event.duration().toMillis(),
                RequestId.current() == null ? "-" : RequestId.current());

        // 실패는 바로 눈에 띄어야 한다. 성공은 조용히 쌓이면 된다.
        if (event.status() == JobStatus.FAILED || event.status() == JobStatus.TIMEOUT
                || event.retryDelay() != null) {
            log.warn(line);
        } else {
            log.info(line);
        }
    }

    /**
     * 작업 상태가 바뀌었다는 사실. 서비스가 관측 코드를 직접 알지 않도록 이벤트로 끊는다.
     *
     * @param duration     접수부터 종료까지. 종료 전이가 아니면 {@code null}.
     * @param stage        실패한 세부 단계 (worker 가 보낸 값, 없으면 마지막 상태). 실패가 아니면 {@code null}.
     * @param attemptCount 이 전이 직후의 시스템 재시도 횟수. 모르면 {@code null}.
     * @param retryDelay   시스템 재시도로 대기열에 돌려보냈을 때 다음 시도까지의 간격. 아니면 {@code null}.
     */
    public record GenerationJobEvent(
            String jobId,
            JobStatus status,
            String workerId,
            String reason,
            Duration duration,
            String stage,
            Integer attemptCount,
            Duration retryDelay) {

        public static GenerationJobEvent of(String jobId, JobStatus status) {
            return new GenerationJobEvent(jobId, status, null, null, null, null, null, null);
        }

        public static GenerationJobEvent of(String jobId, JobStatus status, String workerId) {
            return new GenerationJobEvent(jobId, status, workerId, null, null, null, null, null);
        }

        public static GenerationJobEvent finished(String jobId, JobStatus status, String workerId,
                String reason, Duration duration) {
            return new GenerationJobEvent(jobId, status, workerId, reason, duration, null, null, null);
        }

        /** 일시적 오류로 대기열에 돌려보냈다. {@code reason} 은 worker 가 보고한 오류 코드다. */
        public static GenerationJobEvent retrying(String jobId, JobStatus status, String workerId,
                String reason, String stage, int attemptCount, Duration retryDelay) {
            return new GenerationJobEvent(jobId, status, workerId, reason, null, stage, attemptCount, retryDelay);
        }

        public GenerationJobEvent withStage(String failedStage, int attempts) {
            return new GenerationJobEvent(jobId, status, workerId, reason, duration, failedStage, attempts, retryDelay);
        }
    }
}
