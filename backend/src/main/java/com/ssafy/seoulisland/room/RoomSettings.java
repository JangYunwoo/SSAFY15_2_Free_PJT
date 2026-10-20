package com.ssafy.seoulisland.room;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 게임방 설정 ({@code app.rooms.*}). 시간은 모두 밀리초.
 *
 * @param maxPlayers  방 하나 최대 인원 (방을 만들 때 이보다 작게 고를 수 있음)
 * @param minPlayers  시작에 필요한 최소 인원
 * @param countdownMs 전원 준비 뒤 시작까지
 * @param durationMs  한 판 길이
 * @param graceMs     연결이 끊긴 사람을 기다려 주는 시간 (지나면 나간 것으로 침)
 * @param idleTtlMs   아무 일 없는 대기방을 치우기까지
 * @param resultTtlMs 끝난 방의 결과를 보여 주는 시간
 * @param rewards     순위별 보상 코인 (1등부터). 0점이면 보상 없음
 */
@ConfigurationProperties("app.rooms")
public record RoomSettings(
        int maxPlayers,
        int minPlayers,
        long countdownMs,
        long durationMs,
        long graceMs,
        long idleTtlMs,
        long resultTtlMs,
        int[] rewards) {

    public RoomSettings {
        if (maxPlayers <= 0) maxPlayers = 4;
        if (minPlayers <= 0) minPlayers = 2;
        if (countdownMs <= 0) countdownMs = 3_000;
        if (durationMs <= 0) durationMs = 40_000;
        if (graceMs <= 0) graceMs = 20_000;
        if (idleTtlMs <= 0) idleTtlMs = 600_000;
        if (resultTtlMs <= 0) resultTtlMs = 120_000;
        if (rewards == null || rewards.length == 0) rewards = new int[] {40, 20, 10, 5};
    }
}
