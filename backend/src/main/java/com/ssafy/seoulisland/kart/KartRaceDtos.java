package com.ssafy.seoulisland.kart;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;

/** {@code POST /api/v1/kart-races} 요청·응답·오류 본문. 형식은 backend/docs/kart-races.md. */
public final class KartRaceDtos {

    private KartRaceDtos() {
    }

    public enum Difficulty { BEGINNER, NORMAL, EXPERT }

    public enum InputMode { KEYBOARD, HAND, MIXED }

    /**
     * 검증·정규화를 마친 요청. 시간 값은 소수 셋째 자리(ms)로 맞춘 {@link BigDecimal} 이다.
     * 클라이언트가 보낸 원문 JSON 이 아니라 {@link KartRaceRules#parse} 결과만 이 형태가 된다.
     */
    public record KartRaceRequest(
            UUID raceId,
            String vehicleId,
            Difficulty difficulty,
            InputMode inputMode,
            Integer finishRank,
            BigDecimal finishTime,
            BigDecimal bestLapTime,
            int completedLaps,
            int checkpointCount,
            int driftCount,
            int boostCount,
            BigDecimal offroadTime,
            boolean dnf) {
    }

    public record RaceResult(boolean dnf, Integer finishRank, Double finishTime, Double bestLapTime,
            int completedLaps, int checkpointCount) {
    }

    public record Reward(long awardedCoins, long totalCoins) {
    }

    public record Records(Double bestFinishTime, Double bestLapTime, boolean newBestFinish, boolean newBestLap) {
    }

    /** 정본 응답. 첫 저장 때 kart_races.response_json 에 replay=false 로 저장한다. */
    public record KartRaceResponse(UUID raceId, boolean replay, RaceResult result, Reward reward, Records records,
            String createdAt) {

        public KartRaceResponse asReplay() {
            return new KartRaceResponse(raceId, true, result, reward, records, createdAt);
        }
    }

    public record FieldError(String field, String reason) {
    }

    /** 카트 레이스 전용 오류 본문. 해당하지 않는 칸(fieldErrors, retryable)은 내보내지 않는다. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ErrorBody(String code, String message, String requestId, List<FieldError> fieldErrors,
            Boolean retryable) {
    }
}
