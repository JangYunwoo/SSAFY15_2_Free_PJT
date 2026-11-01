package com.ssafy.seoulisland.ops;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 운영 개요 임계치 (9번 2-e, 기본안 D9 · {@code app.ops.thresholds.*}). 서버가 이 값으로 {@code ok|warn|critical} 을 정한다.
 * 비율은 0~1 (0.8 = 80%). 0 이하 · 빈 값은 기본값.
 *
 * @param cpuWarn            CPU (process · system 중 큰 값) 경고
 * @param cpuCritical        CPU 위험
 * @param heapWarn           힙 사용 / 최대 경고
 * @param heapCritical       힙 위험
 * @param tickP99WarnMs      tick 지연 · 처리 시간 p99 경고 (밀리초, 이보다 크면)
 * @param tickP99CriticalMs  tick p99 위험
 * @param queueOldestWarn    생성 대기열에서 가장 오래 기다린 작업 경고
 * @param islandRideLagWarnMs   동승자 화면 지연 p95 경고 (밀리초, 14번 T8 완료 기준 200)
 * @param islandFastLagWarnMs   빠른 길 서버 안 지연 p95 경고 (밀리초, 기준 5)
 * @param islandResumeRateWarn  재접속 성공률 resume / (resume + expired) 이보다 낮으면 경고 (기준 0.95)
 */
@ConfigurationProperties(prefix = "app.ops.thresholds")
public record OpsThresholds(
        Double cpuWarn,
        Double cpuCritical,
        Double heapWarn,
        Double heapCritical,
        Double tickP99WarnMs,
        Double tickP99CriticalMs,
        Duration queueOldestWarn,
        Double islandRideLagWarnMs,
        Double islandFastLagWarnMs,
        Double islandResumeRateWarn) {

    public static final OpsThresholds DEFAULTS = new OpsThresholds(null, null, null, null, null, null, null, null, null, null);

    public OpsThresholds {
        cpuWarn = positiveOr(cpuWarn, 0.80);
        cpuCritical = positiveOr(cpuCritical, 0.95);
        heapWarn = positiveOr(heapWarn, 0.85);
        heapCritical = positiveOr(heapCritical, 0.95);
        tickP99WarnMs = positiveOr(tickP99WarnMs, 33.0);
        tickP99CriticalMs = positiveOr(tickP99CriticalMs, 100.0);
        queueOldestWarn = queueOldestWarn == null || queueOldestWarn.isZero() || queueOldestWarn.isNegative()
                ? Duration.ofMinutes(10) : queueOldestWarn;
        islandRideLagWarnMs = positiveOr(islandRideLagWarnMs, 200.0);
        islandFastLagWarnMs = positiveOr(islandFastLagWarnMs, 5.0);
        islandResumeRateWarn = positiveOr(islandResumeRateWarn, 0.95);
    }

    private static Double positiveOr(Double v, double fallback) {
        return v == null || v.isNaN() || v <= 0 ? fallback : v;
    }
}
