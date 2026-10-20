package com.ssafy.seoulisland.analytics;

import java.time.Instant;
import java.util.UUID;

/**
 * 기록할 분석 이벤트 한 건.
 *
 * <p>처리 시간은 두 가지 방법으로 정한다.
 * <ul>
 *   <li>{@code durationMs} — 호출한 쪽이 직접 잰 값 (예: 저장 요청 처리 시간)</li>
 *   <li>{@code durationFromKey} — 먼저 기록된 이벤트(dedup 키)부터 {@code occurredAt} 까지.
 *       예: 생성 성공은 같은 회차의 {@code generation_started} 부터 잰다. 그 이벤트가 없으면
 *       {@code fallbackStart} 를 쓴다.</li>
 * </ul>
 *
 * @param eventId       서버가 만든 이벤트 id
 * @param actorHash     익명 사용자 식별자 ({@link ActorHasher})
 * @param jobId         생성 작업 id. 작업이 만들어지기 전에 거절된 요청은 {@code null}
 * @param failureCode   실패 이벤트만. {@link FailureCodes#sanitize} 를 거친 값
 * @param dedupKey      같은 사건이면 같은 값. 두 번째부터는 저장하지 않는다
 * @param clientEventId 클라이언트가 보낸 이벤트 id (CLIENT 출처만)
 */
public record AnalyticsEvent(
        UUID eventId,
        AnalyticsEventName name,
        AnalyticsSource source,
        String actorHash,
        UUID jobId,
        Long durationMs,
        String durationFromKey,
        Instant fallbackStart,
        String failureCode,
        String dedupKey,
        UUID clientEventId,
        Instant occurredAt) {

    public AnalyticsEvent {
        if (eventId == null || name == null || source == null || actorHash == null
                || dedupKey == null || occurredAt == null) {
            throw new IllegalArgumentException("eventId·name·source·actorHash·dedupKey·occurredAt 은 필수다");
        }
        if (name.isFailure() != (failureCode != null)) {
            throw new IllegalArgumentException("실패 이벤트만 실패 코드를 가진다: " + name);
        }
        if (durationMs != null && durationMs < 0) {
            durationMs = 0L;
        }
    }

    public AnalyticsStage stage() {
        return name.stage();
    }
}
