package com.ssafy.seoulisland.analytics;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.storage.ObjectStorageUnavailableException;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

/** DB 없이 확인할 수 있는 분석 기록 규칙. */
class AnalyticsUnitTest {

    @Nested
    @DisplayName("실패 코드")
    class FailureCodeRules {

        @Test
        @DisplayName("코드 문자만 남기고 60자로 자른다 — 메시지·경로·URL 이 섞여 들어오지 않는다")
        void sanitize() {
            assertThat(FailureCodes.sanitize("GPU_OOM")).isEqualTo("GPU_OOM");
            assertThat(FailureCodes.sanitize("bad input")).isEqualTo("BAD_INPUT");
            assertThat(FailureCodes.sanitize("https://x/uploads/a.png?sig=1")).matches("^[A-Z0-9_]{1,60}$");
            assertThat(FailureCodes.sanitize("A".repeat(200))).hasSize(60);
            assertThat(FailureCodes.sanitize(null)).isEqualTo(FailureCodes.UNKNOWN);
            assertThat(FailureCodes.sanitize("  ")).isEqualTo(FailureCodes.UNKNOWN);
            assertThat(FailureCodes.sanitize("한글!")).isEqualTo(FailureCodes.UNKNOWN);
        }

        @Test
        @DisplayName("요청 실패는 응답 오류 코드와 같은 값으로 남긴다")
        void fromException() {
            assertThat(FailureCodes.of(ApiV1Exception.of(ErrorCode.INSUFFICIENT_COIN))).isEqualTo("INSUFFICIENT_COIN");
            assertThat(FailureCodes.of(new ObjectStorageUnavailableException("down", null)))
                    .isEqualTo("STORAGE_UNAVAILABLE");
            assertThat(FailureCodes.of(new IllegalStateException("secret detail"))).isEqualTo("INTERNAL_ERROR");
        }
    }

    @Nested
    @DisplayName("익명 식별자")
    class ActorHash {

        @Test
        @DisplayName("같은 사용자는 같은 값, 다른 사용자는 다른 값이고 원래 id 가 드러나지 않는다")
        void stableAndOpaque() {
            ActorHasher hasher = new ActorHasher("secret-a");
            UUID player = UUID.randomUUID();

            String hash = hasher.hash(player);

            assertThat(hash).matches("^[0-9a-f]{64}$");
            assertThat(hasher.hash(player)).isEqualTo(hash);
            assertThat(hasher.hash(UUID.randomUUID())).isNotEqualTo(hash);
            assertThat(hash).doesNotContain(player.toString().replace("-", ""));
        }

        @Test
        @DisplayName("비밀값이 다르면 결과가 달라 테이블만으로는 되돌릴 수 없다")
        void keyed() {
            UUID player = UUID.randomUUID();
            assertThat(new ActorHasher("secret-a").hash(player))
                    .isNotEqualTo(new ActorHasher("secret-b").hash(player));
        }
    }

    @Nested
    @DisplayName("이벤트 모양")
    class EventShape {

        @Test
        @DisplayName("실패 이벤트만 실패 코드를 가진다")
        void failurePair() {
            assertThatThrownBy(() -> event(AnalyticsEventName.GENERATION_FAILED, null))
                    .isInstanceOf(IllegalArgumentException.class);
            assertThatThrownBy(() -> event(AnalyticsEventName.VEHICLE_SAVED, "X"))
                    .isInstanceOf(IllegalArgumentException.class);
            assertThat(event(AnalyticsEventName.VEHICLE_SAVE_FAILED, "INSUFFICIENT_COIN").stage())
                    .isEqualTo(AnalyticsStage.SAVE);
        }

        @Test
        @DisplayName("이름은 소문자로 주고받는다")
        void wireNames() {
            assertThat(AnalyticsEventName.VEHICLE_DRIVE_STARTED.wireName()).isEqualTo("vehicle_drive_started");
            assertThat(AnalyticsEventName.fromWire("generation_started")).isEqualTo(AnalyticsEventName.GENERATION_STARTED);
            assertThat(AnalyticsEventName.fromWire("GENERATION_STARTED")).isNull();
            assertThat(AnalyticsEventName.fromWire("drop_table")).isNull();
        }

        @Test
        @DisplayName("비율은 분모가 0 이면 비워 두고 소수 넷째 자리에서 반올림한다")
        void rate() {
            assertThat(AnalyticsReportService.rate(1, 0)).isNull();
            assertThat(AnalyticsReportService.rate(1, 3)).isEqualTo(0.3333);
            assertThat(AnalyticsReportService.rate(2, 2)).isEqualTo(1.0);
        }
    }

    @Nested
    @DisplayName("기록기")
    class Recorder {

        private final SimpleMeterRegistry meters = new SimpleMeterRegistry();
        private final ActorHasher hasher = new ActorHasher("unit");

        @AfterEach
        void clearSync() {
            if (TransactionSynchronizationManager.isSynchronizationActive()) {
                TransactionSynchronizationManager.clearSynchronization();
            }
            TransactionSynchronizationManager.setActualTransactionActive(false);
        }

        @Test
        @DisplayName("쓰기가 실패해도 예외를 밖으로 내보내지 않고 dropped 메트릭만 올린다")
        void swallowsWriterFailure() {
            AnalyticsRecorder recorder = new AnalyticsRecorder(new ThrowingWriter(), hasher,
                    new AnalyticsProperties(true, "unit"), meters);

            assertThatCode(() -> {
                recorder.generationStarted(UUID.randomUUID(), UUID.randomUUID(), 0);
                recorder.saveStarted(UUID.randomUUID(), UUID.randomUUID(), "key");
                recorder.saved(UUID.randomUUID(), UUID.randomUUID(), 10);
                recorder.generationRejected(UUID.randomUUID(), ApiV1Exception.of(ErrorCode.INVALID_VIEW_SET));
            }).doesNotThrowAnyException();
            assertThat(recorder.driveStarted(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID())).isFalse();

            assertThat(meters.find("analytics.events.dropped").counters().stream()
                    .mapToDouble(c -> c.count()).sum()).isEqualTo(5.0);
        }

        @Test
        @DisplayName("이벤트를 만드는 중의 실패(사용자 id 없음 등)도 삼킨다")
        void swallowsBuildFailure() {
            CapturingWriter writer = new CapturingWriter();
            AnalyticsRecorder recorder = new AnalyticsRecorder(writer, hasher,
                    new AnalyticsProperties(true, "unit"), meters);

            assertThatCode(() -> recorder.generationStarted(null, UUID.randomUUID(), 0)).doesNotThrowAnyException();
            assertThat(writer.events).isEmpty();
        }

        @Test
        @DisplayName("트랜잭션 안에서 부르면 커밋된 뒤에 쓴다 — 롤백되면 남지 않는다")
        void deferredUntilCommit() {
            CapturingWriter writer = new CapturingWriter();
            AnalyticsRecorder recorder = new AnalyticsRecorder(writer, hasher,
                    new AnalyticsProperties(true, "unit"), meters);
            TransactionSynchronizationManager.initSynchronization();
            TransactionSynchronizationManager.setActualTransactionActive(true);

            recorder.generationStarted(UUID.randomUUID(), UUID.randomUUID(), 0);
            assertThat(writer.events).as("커밋 전에는 쓰지 않는다").isEmpty();

            List<TransactionSynchronization> syncs = TransactionSynchronizationManager.getSynchronizations();
            syncs.forEach(sync -> sync.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));
            assertThat(writer.events).as("롤백되면 쓰지 않는다").isEmpty();

            syncs.forEach(TransactionSynchronization::afterCommit);
            assertThat(writer.events).hasSize(1);
        }

        @Test
        @DisplayName("트랜잭션 밖에서는 바로 쓰고, 멱등 키는 원문 대신 해시로만 남긴다")
        void immediateOutsideTransaction() {
            CapturingWriter writer = new CapturingWriter();
            AnalyticsRecorder recorder = new AnalyticsRecorder(writer, hasher,
                    new AnalyticsProperties(true, "unit"), meters);
            UUID player = UUID.randomUUID();
            UUID job = UUID.randomUUID();

            recorder.saveStarted(player, job, "my-raw-idempotency-key");

            AnalyticsEvent event = writer.events.get(0);
            assertThat(event.name()).isEqualTo(AnalyticsEventName.VEHICLE_SAVE_STARTED);
            assertThat(event.source()).isEqualTo(AnalyticsSource.SERVER);
            assertThat(event.actorHash()).isEqualTo(hasher.hash(player));
            assertThat(event.jobId()).isEqualTo(job);
            assertThat(event.dedupKey()).doesNotContain("my-raw-idempotency-key")
                    .startsWith("vehicle_save_started:" + job + ":");
        }

        @Test
        @DisplayName("같은 사건은 같은 중복 방지 키를 만든다")
        void sameEventSameKey() {
            CapturingWriter writer = new CapturingWriter();
            AnalyticsRecorder recorder = new AnalyticsRecorder(writer, hasher,
                    new AnalyticsProperties(true, "unit"), meters);
            UUID player = UUID.randomUUID();
            UUID job = UUID.randomUUID();

            recorder.saved(player, job, 10);
            recorder.saved(player, job, 20);
            recorder.generationStarted(player, job, 0);
            recorder.generationStarted(player, job, 1);

            assertThat(writer.events.get(0).dedupKey()).isEqualTo(writer.events.get(1).dedupKey());
            assertThat(writer.events.get(2).dedupKey()).isNotEqualTo(writer.events.get(3).dedupKey());
        }

        @Test
        @DisplayName("꺼 두면 아무것도 쓰지 않는다")
        void disabled() {
            CapturingWriter writer = new CapturingWriter();
            AnalyticsRecorder recorder = new AnalyticsRecorder(writer, hasher,
                    new AnalyticsProperties(false, "unit"), meters);

            recorder.generationStarted(UUID.randomUUID(), UUID.randomUUID(), 0);
            assertThat(recorder.driveStarted(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID())).isFalse();

            assertThat(writer.events).isEmpty();
        }
    }

    // --- 도우미 -------------------------------------------------------------

    private static AnalyticsEvent event(AnalyticsEventName name, String failureCode) {
        return new AnalyticsEvent(UUID.randomUUID(), name, AnalyticsSource.SERVER, "0".repeat(64),
                UUID.randomUUID(), null, null, null, failureCode, "k", null, Instant.now());
    }

    private static final class ThrowingWriter extends AnalyticsEventWriter {
        ThrowingWriter() {
            super(null);
        }

        @Override
        public boolean insert(AnalyticsEvent event) {
            throw new IllegalStateException("analytics table is gone");
        }
    }

    private static final class CapturingWriter extends AnalyticsEventWriter {
        final List<AnalyticsEvent> events = new ArrayList<>();

        CapturingWriter() {
            super(null);
        }

        @Override
        public boolean insert(AnalyticsEvent event) {
            events.add(event);
            return true;
        }
    }
}
