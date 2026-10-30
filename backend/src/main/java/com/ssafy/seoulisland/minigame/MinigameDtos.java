package com.ssafy.seoulisland.minigame;

import java.util.List;
import java.util.UUID;

/** 섬 미니게임 판 티켓 · 결과 (S9). */
public final class MinigameDtos {

    private MinigameDtos() {
    }

    /**
     * {@code POST /api/v1/games/{id}/start} 응답. seed 는 나중에 판 재현 · 검증에 쓸 수 있게 서버가 정한다.
     * taste: 아직 안 열린 등급의 오늘 맛보기 판 (보상 · 랭킹 · 시즌 없음).
     */
    public record Ticket(UUID ticketId, String gameId, long seed, String startedAt, boolean taste) {
    }

    /**
     * Camera-capable games record the selected control mode at run start.
     * taste: 잠긴 콘텐츠를 오늘 맛보기로 하겠다 (열린 게임이면 무시하고 보통 판).
     */
    public record StartRequest(String inputMode, Boolean taste) {
    }

    /** {@code POST /api/v1/games/{id}/results} 본문. ticketId 가 없으면 옛 클라이언트 (유예 기간에만 점수만 기록). 화면이 보낸 coins 는 무시. */
    public record SubmitRequest(UUID ticketId, Integer score, Integer coins, ConstructionResults.Details construction) {
        public SubmitRequest(UUID ticketId,Integer score,Integer coins){this(ticketId,score,coins,null);}
    }

    /**
     * 결과. 거절도 200 으로 돌려준다 (accepted=false · reason · 쉬운 말 message) — 화면은 결과 창을 그대로 보여 주고 보상만 0.
     *
     * @param coins        이번 판에 실제로 준 냥 (서버 공식 · 하루 한도 뒤)
     * @param capped       하루 한도 때문에 줄었는지
     * @param coinBalance  지금 냥 잔액
     */
    public record SubmitResult(boolean accepted, String reason, String message, int score, int best, boolean newBest,
            long coins, boolean capped, long coinBalance) {
    }

    /** {@code GET /api/v1/games/played} 응답: 한 번이라도 끝까지 해 본 미니게임 id */
    public record Played(List<String> games) {
    }

    /** 랭킹 한 줄. 같은 점수면 그 점수를 먼저 낸 주민이 앞 (순위가 겹치지 않음). */
    public record RankingEntry(int rank, String nickname, int score) {
    }

    /**
     * {@code GET /api/v1/games/{id}/rankings} 응답. 주민마다 가장 높은 인정 점수 하나씩.
     * 전체(all): ACCEPTED · LEGACY, 시즌(season): 이번 시즌 창 안 ACCEPTED 만 (GameSeasonStandings).
     *
     * @param me           로그인한 주민의 순위 (기록이 없거나 손님이면 null)
     * @param period       all | season
     * @param season       시즌 번호 (season 일 때만)
     * @param seasonEndsAt 이번 시즌이 끝나는 때 (ISO-8601, season 일 때만)
     */
    public record Ranking(String gameId, List<RankingEntry> items, RankingEntry me, String period, Integer season, String seasonEndsAt) {
        public Ranking(String gameId, List<RankingEntry> items, RankingEntry me) {
            this(gameId, items, me, "all", null, null);
        }
    }
}
