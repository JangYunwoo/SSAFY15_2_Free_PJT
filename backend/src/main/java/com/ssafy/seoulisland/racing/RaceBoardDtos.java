package com.ssafy.seoulisland.racing;

import java.util.List;
import java.util.UUID;

/** 레이스 랭킹 · 고스트 응답. 다른 플레이어는 닉네임 · 기록 · 차량 외형 이름만 보인다 (playerId 없음). */
public final class RaceBoardDtos {

    private RaceBoardDtos() {
    }

    public record Board(String kind, String key, String mode, String rule, String scope) {
    }

    /** badge = 시즌 꾸미기 배지 이모지(19단계, 가장 최근 것 · 없으면 null). 성능과 무관 */
    public record Row(int rank, String nickname, double time, Double bestLap, String vehicle, boolean me, boolean ghost,
            UUID raceId, String badge) {
    }

    public record Page(Board board, int page, int size, long total, List<Row> rows, Row mine) {
    }

    /** 고스트 저장 요청 (입력 trace). inputs[i] = [tick, throttle, brake, steer, drift(0/1), recover(0/1)] */
    public record GhostRequest(int simVersion, int hz, long seed, String checksum, int finishTick, List<List<Double>> inputs) {
    }

    public record GhostSaved(UUID raceId, boolean replay) {
    }

    public record Ghost(UUID raceId, String nickname, boolean mine, String trackId, String mode, double finishTime,
            int simVersion, int hz, long seed, String checksum, int finishTick, List<List<Double>> inputs) {
    }
}
