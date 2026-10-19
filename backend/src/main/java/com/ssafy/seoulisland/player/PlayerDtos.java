package com.ssafy.seoulisland.player;

import java.util.List;
import java.util.Map;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** 주민 API 요청·응답 */
public final class PlayerDtos {

    private PlayerDtos() {
    }

    public record LoginRequest(
            @NotBlank(message = "이름을 입력해 주세요")
            @Size(max = 8, message = "이름은 8글자까지예요")
            String nickname,
            Map<String, Object> look) {
    }

    public record UpdateRequest(Map<String, Object> look, Map<String, Object> dex) {
    }

    public record SpendRequest(
            @Min(value = 1, message = "1벨 이상만 쓸 수 있어요")
            @Max(value = 100000, message = "한 번에 너무 많이 쓸 수 없어요")
            int amount,
            String reason) {
    }

    public record PlayerResponse(
            Long id,
            String nickname,
            Map<String, Object> look,
            long coins,
            Map<String, Integer> best,
            Map<String, Object> dex,
            Map<String, Object> stamps,
            Map<String, Integer> inventory,
            List<Map<String, Object>> house) {
    }

    public record StampResponse(int reward, PlayerResponse player) {
    }
}
