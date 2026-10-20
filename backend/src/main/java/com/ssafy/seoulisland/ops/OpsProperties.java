package com.ssafy.seoulisland.ops;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 베타 운영 감시 기준 (app.ops.*).
 *
 * @param workerStaleAfter  worker 의 마지막 활동이 이보다 오래되면 죽은 것으로 본다.
 *                          worker 는 작업이 없어도 몇 초마다 claim 을 부르므로 넉넉히 잡아도 된다.
 * @param queueStaleAfter   QUEUED 로 이보다 오래 기다린 작업은 "밀렸다"로 본다
 * @param runningStaleAfter 실행 중인데 heartbeat 가 이보다 오래 없는 작업은 "멈췄다"로 본다.
 *                          임대 만료 회수가 정상이면 이 상태가 오래 남지 않는다.
 */
@ConfigurationProperties(prefix = "app.ops")
public record OpsProperties(
        Duration workerStaleAfter,
        Duration queueStaleAfter,
        Duration runningStaleAfter) {

    public OpsProperties {
        workerStaleAfter = positiveOr(workerStaleAfter, Duration.ofMinutes(2));
        queueStaleAfter = positiveOr(queueStaleAfter, Duration.ofMinutes(10));
        runningStaleAfter = positiveOr(runningStaleAfter, Duration.ofMinutes(15));
    }

    private static Duration positiveOr(Duration value, Duration fallback) {
        return value == null || value.isZero() || value.isNegative() ? fallback : value;
    }
}
