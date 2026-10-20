package com.ssafy.seoulisland.analytics;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.UUID;
import java.util.function.Supplier;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import com.ssafy.seoulisland.generation.GenerationJob;

import io.micrometer.core.instrument.MeterRegistry;

/**
 * 생성 -> 저장 -> 운전 퍼널 기록.
 *
 * <p><b>기록 실패가 기능을 멈추지 않는다.</b> 모든 예외를 여기서 삼키고 경고 로그와
 * {@code analytics.events.dropped} 메트릭만 남긴다. 분석 데이터 한 줄 때문에 사용자의 차가
 * 만들어지지 않으면 안 된다.
 *
 * <p><b>트랜잭션 안에서 부르면 커밋된 뒤에 쓴다.</b> 롤백된 작업의 "성공" 이벤트가 남으면
 * 성공률이 부풀려진다. 트랜잭션 밖(컨트롤러)에서 부르면 바로 쓴다. 요청이 예외로 끝난 실패는
 * 트랜잭션이 롤백되므로 반드시 트랜잭션 밖에서 기록한다.
 *
 * <h2>중복 방지 키</h2>
 * <pre>
 * generation_started   : {jobId}:{사용자 재생성 회차}
 * generation_succeeded : {jobId}                     (성공은 작업당 한 번뿐)
 * generation_failed    : {jobId}:{회차}  또는 request:{eventId} (작업 생성 전 거절)
 * vehicle_save_started : {jobId}:{멱등 키 해시}       (같은 키 재전송은 같은 시도)
 * vehicle_saved        : {jobId}                     (같은 결과는 한 번만 살 수 있다)
 * vehicle_save_failed  : {jobId}:{멱등 키 해시}:{코드}
 * vehicle_drive_started: {jobId}                     (차마다 첫 운전만)
 * </pre>
 *
 * <p>로그·키에는 원본 이미지, 저장 키, signed URL, 이메일, 토큰, 오류 메시지를 넣지 않는다.
 * 멱등 키도 그대로 넣지 않고 해시 앞부분만 쓴다.
 */
@Component
public class AnalyticsRecorder {

    private static final Logger log = LoggerFactory.getLogger("analytics");

    private final AnalyticsEventWriter writer;
    private final ActorHasher actors;
    private final AnalyticsProperties properties;
    private final MeterRegistry meters;

    public AnalyticsRecorder(AnalyticsEventWriter writer, ActorHasher actors,
            AnalyticsProperties properties, MeterRegistry meters) {
        this.writer = writer;
        this.actors = actors;
        this.properties = properties;
        this.meters = meters;
    }

    // --- 생성 ---------------------------------------------------------------

    /** 작업 접수(또는 사용자 재생성 접수). {@code round} 는 사용자 재생성 회차다. */
    public void generationStarted(UUID playerId, UUID jobId, int round) {
        submit(() -> server(AnalyticsEventName.GENERATION_STARTED, playerId, jobId, null,
                null, null, startedKey(jobId, round)));
    }

    /** 작업이 만들어지기도 전에 거절된 생성 요청 (제한 초과·잘못된 입력 등). */
    public void generationRejected(UUID playerId, Throwable error) {
        submit(() -> {
            UUID eventId = UUID.randomUUID();
            return new AnalyticsEvent(eventId, AnalyticsEventName.GENERATION_FAILED, AnalyticsSource.SERVER,
                    actors.hash(playerId), null, null, null, null, FailureCodes.of(error),
                    "generation_failed:request:" + eventId, null, Instant.now());
        });
    }

    public void generationSucceeded(GenerationJob job) {
        submit(() -> {
            UUID jobId = job.getId();
            return server(AnalyticsEventName.GENERATION_SUCCEEDED, job.getRequesterPlayer().getId(), jobId,
                    null, startedKey(jobId, job.getUserRetryCount()), job.getCreatedAt(),
                    "generation_succeeded:" + jobId);
        });
    }

    /** 작업이 실패로 끝났다 (worker 실패·검사 탈락·시간 초과·취소). 시스템 재시도로 대기열에 돌아간 것은 아니다. */
    public void generationFailed(GenerationJob job, String failureCode) {
        submit(() -> {
            UUID jobId = job.getId();
            int round = job.getUserRetryCount();
            return server(AnalyticsEventName.GENERATION_FAILED, job.getRequesterPlayer().getId(), jobId,
                    FailureCodes.sanitize(failureCode), startedKey(jobId, round), job.getCreatedAt(),
                    "generation_failed:" + jobId + ":" + round);
        });
    }

    // --- 저장 ---------------------------------------------------------------

    public void saveStarted(UUID playerId, UUID jobId, String idempotencyKey) {
        submit(() -> server(AnalyticsEventName.VEHICLE_SAVE_STARTED, playerId, jobId, null, null, null,
                "vehicle_save_started:" + jobId + ":" + shortHash(idempotencyKey)));
    }

    public void saved(UUID playerId, UUID jobId, long durationMs) {
        submit(() -> new AnalyticsEvent(UUID.randomUUID(), AnalyticsEventName.VEHICLE_SAVED,
                AnalyticsSource.SERVER, actors.hash(playerId), jobId, durationMs, null, null, null,
                "vehicle_saved:" + jobId, null, Instant.now()));
    }

    public void saveFailed(UUID playerId, UUID jobId, String idempotencyKey, Throwable error, long durationMs) {
        submit(() -> {
            String code = FailureCodes.of(error);
            return new AnalyticsEvent(UUID.randomUUID(), AnalyticsEventName.VEHICLE_SAVE_FAILED,
                    AnalyticsSource.SERVER, actors.hash(playerId), jobId, durationMs, null, null, code,
                    "vehicle_save_failed:" + jobId + ":" + shortHash(idempotencyKey) + ":" + code,
                    null, Instant.now());
        });
    }

    // --- 운전 ---------------------------------------------------------------

    /**
     * 내 차로 운전을 시작했다. 브라우저가 알려 주는 이벤트라 출처는 {@code CLIENT} 다.
     *
     * <p>어떤 작업의 차인지는 서버가 소유 자산에서 찾아 넘긴다. 처리 시간도 클라이언트 값을
     * 쓰지 않고 서버가 저장 시각부터 잰다.
     *
     * @return 새로 기록했으면 {@code true}. 이미 기록된 첫 운전이거나 기록에 실패하면 {@code false}
     */
    public boolean driveStarted(UUID playerId, UUID jobId, UUID clientEventId) {
        if (!properties.enabled()) {
            return false;
        }
        try {
            return write(new AnalyticsEvent(UUID.randomUUID(), AnalyticsEventName.VEHICLE_DRIVE_STARTED,
                    AnalyticsSource.CLIENT, actors.hash(playerId), jobId, null,
                    "vehicle_saved:" + jobId, null, null,
                    "vehicle_drive_started:" + jobId, clientEventId, Instant.now()));
        } catch (RuntimeException e) {
            dropped(AnalyticsEventName.VEHICLE_DRIVE_STARTED, e);
            return false;
        }
    }

    // --- 공통 ---------------------------------------------------------------

    private AnalyticsEvent server(AnalyticsEventName name, UUID playerId, UUID jobId, String failureCode,
            String durationFromKey, Instant fallbackStart, String dedupKey) {
        return new AnalyticsEvent(UUID.randomUUID(), name, AnalyticsSource.SERVER, actors.hash(playerId),
                jobId, null, durationFromKey, fallbackStart, failureCode, dedupKey, null, Instant.now());
    }

    /**
     * 이벤트를 만들고 쓴다. 만드는 중의 예외(지연 로딩 실패 등)도 기능으로 새지 않게 잡는다.
     * 이벤트 시각은 지금(사건 시각)이고, 트랜잭션 안이면 쓰기만 커밋 뒤로 미룬다.
     */
    private void submit(Supplier<AnalyticsEvent> build) {
        if (!properties.enabled()) {
            return;
        }
        AnalyticsEvent event;
        try {
            event = build.get();
        } catch (RuntimeException e) {
            dropped(null, e);
            return;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()
                && TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    safeWrite(event);
                }
            });
            return;
        }
        safeWrite(event);
    }

    private void safeWrite(AnalyticsEvent event) {
        try {
            write(event);
        } catch (RuntimeException e) {
            dropped(event.name(), e);
        }
    }

    private boolean write(AnalyticsEvent event) {
        boolean inserted = writer.insert(event);
        meters.counter("analytics.events", "event", event.name().wireName(),
                "result", inserted ? "recorded" : "duplicate").increment();
        return inserted;
    }

    /** 예외 메시지는 남기지 않는다. SQL 오류 메시지에 값이 그대로 실릴 수 있다. */
    private void dropped(AnalyticsEventName name, RuntimeException e) {
        String event = name == null ? "unknown" : name.wireName();
        try {
            meters.counter("analytics.events.dropped", "event", event).increment();
        } catch (RuntimeException ignored) {
            // 메트릭까지 실패해도 기능은 계속한다
        }
        log.warn("event=analytics_dropped name={} error={}", event, e.getClass().getSimpleName());
    }

    private static String startedKey(UUID jobId, int round) {
        return "generation_started:" + jobId + ":" + round;
    }

    /** 멱등 키는 클라이언트가 정한 문자열이라 그대로 남기지 않는다. 같은 키끼리 묶을 만큼만 쓴다. */
    static String shortHash(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(String.valueOf(value).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest, 0, 8);
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 을 쓸 수 없습니다", e);
        }
    }
}
