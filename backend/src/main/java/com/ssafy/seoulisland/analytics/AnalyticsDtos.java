package com.ssafy.seoulisland.analytics;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** 분석 API 요청·응답. */
public final class AnalyticsDtos {

    private AnalyticsDtos() {
    }

    /**
     * 브라우저가 보내는 이벤트.
     *
     * <p>받는 값이 일부러 적다. 사용자·작업·시각·처리 시간은 서버가 정한다.
     * 클라이언트가 고를 수 있는 것은 "어떤 차로 운전을 시작했나"뿐이다.
     *
     * @param eventId        클라이언트가 만든 UUID. 같은 요청 재전송을 막는 데만 쓴다
     * @param eventName      지금은 {@code vehicle_drive_started} 만 받는다
     * @param vehicleAssetId 탄 차. 서버가 소유 여부를 확인하고 어느 생성 작업의 차인지 찾는다
     */
    public record ClientEventRequest(
            @NotNull UUID eventId,
            @NotBlank @Size(max = 40) String eventName,
            @NotNull UUID vehicleAssetId) {
    }

    /** @param recorded 새로 남겼으면 true. 이미 남긴 첫 운전·내 차가 아님·기록 실패는 false */
    public record ClientEventResponse(boolean recorded) {
    }

    // --- 운영 집계 ----------------------------------------------------------

    public record FunnelReport(
            Instant from,
            Instant to,
            Funnel funnel,
            List<StageStats> stages,
            List<FailureBreakdown> failures) {
    }

    /**
     * 기간 안에 생성을 시작한 작업(코호트)이 어디까지 갔나. 모두 <b>서로 다른 작업 수</b>다.
     * 비율은 앞 단계 대비이고, 분모가 0 이면 {@code null}.
     */
    public record Funnel(
            long generationStarted,
            long generationSucceeded,
            long saveStarted,
            long vehicleSaved,
            long driveStarted,
            Double generationSuccessRate,
            Double saveStartRate,
            Double saveSuccessRate,
            Double driveRate,
            Double overallConversionRate) {
    }

    /**
     * 기간 안에 일어난 이벤트 기준 단계별 통계 (재시도 포함 시도 수).
     *
     * @param attempts    시작 이벤트 수 (운전은 첫 운전 수)
     * @param succeeded   성공 이벤트 수
     * @param failed      작업이 있는 실패 이벤트 수
     * @param rejected    작업이 만들어지기 전에 거절된 요청 수 (생성 단계만)
     * @param successRate 끝난 것 중 성공 비율 = succeeded / (succeeded + failed)
     * @param failureRate 끝난 것 중 실패 비율
     */
    public record StageStats(
            AnalyticsStage stage,
            long attempts,
            long succeeded,
            long failed,
            long rejected,
            Double successRate,
            Double failureRate,
            DurationStats successDurationMs,
            DurationStats failureDurationMs) {
    }

    public record DurationStats(long count, Double avg, Double p50, Double p95, Long max) {
        public static DurationStats empty() {
            return new DurationStats(0, null, null, null, null);
        }
    }

    /** @param beforeJob 작업이 만들어지기 전 거절(true)인지, 작업이 실패로 끝난 것(false)인지 */
    public record FailureBreakdown(
            AnalyticsStage stage,
            String eventName,
            String failureCode,
            boolean beforeJob,
            long events,
            long jobs) {
    }
}
