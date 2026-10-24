package com.ssafy.seoulisland.minigame;

import java.util.UUID;

/** 섬 미니게임 판 티켓 · 결과 (S9). */
public final class MinigameDtos {

    private MinigameDtos() {
    }

    /** {@code POST /api/v1/games/{id}/start} 응답. seed 는 나중에 판 재현 · 검증에 쓸 수 있게 서버가 정한다. */
    public record Ticket(UUID ticketId, String gameId, long seed, String startedAt) {
    }

    /** {@code POST /api/v1/games/{id}/results} 본문. ticketId 가 없으면 옛 클라이언트 (유예 기간에만 점수만 기록). 화면이 보낸 coins 는 무시. */
    public record SubmitRequest(UUID ticketId, Integer score, Integer coins) {
    }

    /**
     * 결과. 거절도 200 으로 돌려준다 (accepted=false · reason · 쉬운 말 message) — 화면은 결과 창을 그대로 보여 주고 보상만 0.
     *
     * @param coins        이번 판에 실제로 준 벨 (서버 공식 · 하루 한도 뒤)
     * @param capped       하루 한도 때문에 줄었는지
     * @param coinBalance  지금 벨 잔액
     */
    public record SubmitResult(boolean accepted, String reason, String message, int score, int best, boolean newBest,
            long coins, boolean capped, long coinBalance) {
    }
}
