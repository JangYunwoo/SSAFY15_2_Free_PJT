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

    /** 서버에 저장하는 싱글 모드. 연습(PRACTICE)은 저장하지 않으므로 여기 없다. */
    public enum Mode { GRAND_PRIX, TIME_ATTACK }

    /**
     * 검증·정규화를 마친 요청. 시간 값은 소수 셋째 자리(ms)로 맞춘 {@link BigDecimal} 이다.
     * 클라이언트가 보낸 원문 JSON 이 아니라 {@link KartRaceRules#parse} 결과만 이 형태가 된다.
     * trackId·mode 가 없던 예전 요청은 초보 코스(rookie) 그랑프리다.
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
            boolean dnf,
            String trackId,
            Mode mode) {

        /** 예전 13개 필드 요청 (초보 코스 그랑프리). */
        public KartRaceRequest(UUID raceId, String vehicleId, Difficulty difficulty, InputMode inputMode,
                Integer finishRank, BigDecimal finishTime, BigDecimal bestLapTime, int completedLaps,
                int checkpointCount, int driftCount, int boostCount, BigDecimal offroadTime, boolean dnf) {
            this(raceId, vehicleId, difficulty, inputMode, finishRank, finishTime, bestLapTime, completedLaps,
                    checkpointCount, driftCount, boostCount, offroadTime, dnf, KartTracks.DEFAULT_TRACK,
                    Mode.GRAND_PRIX);
        }

        public boolean legacy() {
            return KartTracks.DEFAULT_TRACK.equals(trackId) && mode == Mode.GRAND_PRIX;
        }
    }

    /** 내 트랙·모드별 최고 기록 한 줄 ({@code GET /api/v1/kart-races/records}). */
    public record TrackRecord(String trackId, Mode mode, Double bestFinishTime, Double bestLapTime, int races,
            int finishes) {
    }

    public record TrackRecords(java.util.List<TrackRecord> records) {
    }

    /** trackId·mode 는 V48 전에 저장된 응답(response_json) 재전송이면 null 이다 → 초보 코스 그랑프리. */
    public record RaceResult(boolean dnf, Integer finishRank, Double finishTime, Double bestLapTime,
            int completedLaps, int checkpointCount, String trackId, Mode mode) {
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

    /** 출발 {@code POST /api/v1/kart-races/start} — raceId 는 클라이언트가 만든 그 판의 id (결과 저장 때 같은 값) */
    public record StartRequest(UUID raceId, String trackId, Mode mode) {
    }

    public record StartResponse(UUID raceId, String startedAt) {
    }

    public record FieldError(String field, String reason) {
    }

    /** 카트 레이스 전용 오류 본문. 해당하지 않는 칸(fieldErrors, retryable)은 내보내지 않는다. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ErrorBody(String code, String message, String requestId, List<FieldError> fieldErrors,
            Boolean retryable) {
    }
}
