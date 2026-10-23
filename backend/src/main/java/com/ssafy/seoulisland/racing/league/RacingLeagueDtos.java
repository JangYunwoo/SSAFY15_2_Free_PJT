package com.ssafy.seoulisland.racing.league;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;

/** 레이싱 리그 기록 API 요청 · 응답 (4a). */
public final class RacingLeagueDtos {
    private RacingLeagueDtos() {
    }

    /** 출발 티켓: 이 판의 티어 · 차 · 스탯 · 맵을 서버가 기록한다. */
    public record StartRequest(UUID raceId, String tier, String carId, String carKey, Map<String, Integer> stats,
            String mapId, Integer laps, Integer aiCount) {
    }

    public record StartResponse(UUID raceId, String startedAt, BigDecimal refLap) {
    }

    /**
     * 결과. splits = 구간을 지날 때마다 경기 시계(초, 초록불부터)를 지난 순서대로 — 1랩 0~7구간, 2랩 0~7 … .
     * 마지막 split 이 결승선이고 finishTime 과 같아야 한다. 기권(dnf)은 지난 구간까지만.
     */
    public record ResultRequest(UUID raceId, Boolean dnf, Integer finishRank, BigDecimal finishTime, List<Split> splits) {
    }

    public record Split(Integer lap, Integer sector, BigDecimal t) {
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ResultResponse(UUID raceId, boolean replay, String tier, String mapId, int laps, boolean dnf,
            Integer finishRank, BigDecimal finishTime, BigDecimal bestLapTime, List<BigDecimal> lapTimes,
            Records records, String createdAt) {
        ResultResponse asReplay() {
            return new ResultResponse(raceId, true, tier, mapId, laps, dnf, finishRank, finishTime, bestLapTime, lapTimes, records, createdAt);
        }
    }

    /** 이 티어 · 맵 내 최고 기록 (이 판 포함). */
    public record Records(BigDecimal bestFinish, BigDecimal bestLap, boolean newBestFinish, boolean newBestLap) {
    }

    public record CarBuild(String tier, String carKey, Map<String, Integer> stats, String source, String updatedAt) {
    }

    public record CarBuilds(List<CarBuild> items) {
    }

    public record FieldError(String field, String reason) {
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ErrorBody(String code, String message, String requestId, List<FieldError> fieldErrors) {
    }
}
