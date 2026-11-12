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

    /**
     * 출발 티켓: 이 판의 티어 · 차 · 스탯 · 맵을 서버가 기록한다.
     * mode = record(기본, 고른 맵 기록) · ranked(랭크전: 티어는 내 랭크 티어, 맵 · 랩 · AI 수는 서버가 정함 — mapId · laps · aiCount 무시).
     */
    /** assistProfile = 주행 보조 프로필 (racing-tiers.json assistProfiles, 없으면 클래스 기본). 서버가 클래스와 짝을 검사한다. */
    public record StartRequest(UUID raceId, String tier, String carId, String carKey, Map<String, Integer> stats,
            String mapId, Integer laps, Integer aiCount, String mode, String assistProfile) {
    }

    /**
     * ai = 서버 AI 기록 (랭크전 · AI 가 있는 기록 판, 빠른 순, 결과 순위는 이걸로 계산).
     * aiLap · aiStart = 그 기록의 기준 (AI 페이스 1 랩 · 출발 손실): 화면 속 AI 가 이 시간표대로 들어오게 페이스를 맞추는 데 씀.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    /** agents = AI 자리에 앉은 에이전트 (이름 · 섬 생김새, ai 와 같은 순서 · 아케이드는 순서만). 없으면 빈 목록. */
    public record StartResponse(UUID raceId, String startedAt, BigDecimal refLap, String mode, String tier, String mapId,
            Integer laps, Integer aiCount, List<RacingRank.AiEntry> ai, BigDecimal aiLap, BigDecimal aiStart,
            List<RacingAgentDrivers.AgentDriver> agents) {
        public StartResponse(UUID raceId, String startedAt, BigDecimal refLap, String mode, String tier, String mapId,
                Integer laps, Integer aiCount, List<RacingRank.AiEntry> ai, BigDecimal aiLap, BigDecimal aiStart) {
            this(raceId, startedAt, refLap, mode, tier, mapId, laps, aiCount, ai, aiLap, aiStart, List.of());
        }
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
            Records records, String createdAt, String mode, RankChange rank, List<Standing> standings, RacingXpService.XpChange xp) {
        ResultResponse asReplay() {
            return new ResultResponse(raceId, true, tier, mapId, laps, dnf, finishRank, finishTime, bestLapTime, lapTimes, records, createdAt,
                    mode, rank, standings, xp);
        }
    }

    /** 랭크전 결과표 한 줄 (서버 AI 기록 + 나, 빠른 순 · 미완주는 맨 뒤 time=null). */
    public record Standing(String name, BigDecimal time, boolean me) {
    }

    /**
     * 랭크전 RP 변화. delta = 표에서 나온 RP(승급전 · 강등전 판은 0), event = RacingRank.Outcome.event.
     * series = 끝난 뒤 진행 중인 승급전 · 강등전 (없으면 null).
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    /** rewards = 이 판으로 새로 받은 승급 보상 이름 (6a, 없으면 생략). */
    public record RankChange(String tierBefore, int rpBefore, String tier, int rp, int delta, String event, Series series, List<String> rewards) {
    }

    /** 승급전 · 강등 보호전: 판 수 · 통과 판 수 · 통과해야 할 판 수 · 전체 판 수 · 통과 순위. */
    public record Series(String kind, int games, int wins, int need, int total, int topRank) {
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ProfileView(int season, String tier, int rp, int rpMax, Series series, String peakTier, int rankedGames,
            Integer rank, String seasonEndsAt, boolean demoUnlock, RacingXpService.XpView xp) {
    }

    public record RankingRow(int rank, String nickname, String tier, int rp, String series, boolean me) {
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record RankingPage(int season, String tier, String scope, List<RankingRow> items, RankingRow mine) {
    }

    public record MapRow(int rank, String nickname, BigDecimal bestLap, BigDecimal bestFinish, boolean me) {
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record MapPage(String tier, String mapId, String scope, List<MapRow> items, MapRow mine) {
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
