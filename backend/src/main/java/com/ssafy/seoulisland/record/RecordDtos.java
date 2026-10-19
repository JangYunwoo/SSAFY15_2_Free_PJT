package com.ssafy.seoulisland.record;

import com.ssafy.seoulisland.player.PlayerDtos.PlayerResponse;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;

public final class RecordDtos {

    private RecordDtos() {
    }

    public record SubmitRequest(
            @NotBlank(message = "미니게임을 알려 주세요") String gameId,
            @Min(value = 0, message = "점수가 올바르지 않아요") @Max(value = 1_000_000, message = "점수가 올바르지 않아요") int score,
            @Min(value = 0, message = "벨이 올바르지 않아요") int coins) {
    }

    public record SubmitResponse(int bestScore, boolean newBest, Long rank, PlayerResponse player) {
    }

    public record RankingEntry(long rank, String nickname, int score) {
    }
}
