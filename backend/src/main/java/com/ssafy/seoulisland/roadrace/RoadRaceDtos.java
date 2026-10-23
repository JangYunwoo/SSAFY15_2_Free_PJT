package com.ssafy.seoulisland.roadrace;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

/** {@code POST /api/v1/road-races} 요청·응답. 형식은 backend/docs/road-races.md. */
public final class RoadRaceDtos {

    private RoadRaceDtos() {
    }

    /** 검증·정규화한 요청. 시간은 소수 셋째 자리(ms). splits[i] = i번째 체크포인트 통과 시각(벌점 포함 누적, 초). */
    public record RoadRaceRequest(UUID raceId, String courseId, String vehicleModelCode, boolean finished,
            BigDecimal finishTime, List<BigDecimal> splits, int returns, BigDecimal offCourseTime) {
    }

    /** {@code POST /api/v1/road-races/start} 출발 티켓 (카운트다운을 시작할 때). */
    public record StartRequest(UUID raceId, String courseId) {
    }

    public record StartResponse(UUID raceId, String startedAt) {
    }

    public record RaceResult(String courseId, boolean finished, Double finishTime, int checkpointCount, int returns) {
    }

    public record Reward(long awardedCoins, long totalCoins) {
    }

    public record Records(Double bestTime, boolean newBest) {
    }

    public record RoadRaceResponse(UUID raceId, boolean replay, RaceResult result, Reward reward, Records records,
            String createdAt) {
        public RoadRaceResponse asReplay() {
            return new RoadRaceResponse(raceId, true, result, reward, records, createdAt);
        }
    }

    /** 내 코스별 최고 기록. */
    public record CourseRecord(String courseId, Double bestTime, int races, int finishes) {
    }

    public record CourseRecords(List<CourseRecord> records) {
    }
}
