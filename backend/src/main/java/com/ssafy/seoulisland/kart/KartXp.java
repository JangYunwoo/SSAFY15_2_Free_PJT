package com.ssafy.seoulisland.kart;

import java.util.UUID;

import com.ssafy.seoulisland.game.xp.GameMastery;
import com.ssafy.seoulisland.game.xp.GameXpService;
import com.ssafy.seoulisland.game.xp.GameXpService.Award;
import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;

/**
 * 카트 판의 공통 숙련 경험치 (게임 id {@code kart}, 3번 작업 3단계). 레이싱 리그 RP · 냥 규칙은 건드리지 않는다.
 *
 * <ul>
 *   <li>타임트라이얼 · 그랑프리 ({@code KartRaceService}): 상대가 클라이언트 AI 라 순위를 믿지 않는다 —
 *       완주 6 + 개인 최고 기록 4, 미완주 1. 서버 출발 티켓이 있는 판만.</li>
 *   <li>멀티 방 ({@code KartRoomService}): 사람끼리 · 서버가 순위와 기록을 잰다 — 순위 경험치 ({@link GameMastery#placementXp},
 *       1위 10 · 한 순위마다 -1 × 배율). 완주한 사람이 둘 미만이면 혼자 달린 판이라 절반. 중도에 나간 사람 0 ({@code left}), 미완주 0 ({@code dnf}).</li>
 * </ul>
 */
public final class KartXp {
    public static final String TIME_TRIAL = "KART_RACE";
    public static final String ROOM = "KART_ROOM";

    private KartXp() {
    }

    public static Award timeTrial(UUID raceId, UUID playerId, boolean dnf, boolean newBest, Double seconds) {
        if (dnf) return new Award(TIME_TRIAL, raceId.toString(), playerId, GameXpService.RACING_GAME, Outcome.LOSS, 1, null, null, seconds);
        return new Award(TIME_TRIAL, raceId.toString(), playerId, GameXpService.RACING_GAME, Outcome.COMPLETE, 6 + (newBest ? 4 : 0), null, null,
                seconds);
    }

    /** @param finishers 완주한 사람 수 */
    public static Award room(UUID roomId, UUID playerId, boolean finished, boolean left, int rank, long finishers, Double seconds) {
        String id = roomId.toString();
        if (left) return new Award(ROOM, id, playerId, GameXpService.RACING_GAME, Outcome.LOSS, 0, "left", null, seconds);
        if (!finished || rank < 1) return new Award(ROOM, id, playerId, GameXpService.RACING_GAME, Outcome.LOSS, 0, "dnf", null, seconds);
        int xp = GameMastery.placementXp(rank);
        boolean alone = finishers < 2;
        if (alone) xp /= 2;
        return new Award(ROOM, id, playerId, GameXpService.RACING_GAME, rank == 1 && !alone ? Outcome.WIN : Outcome.COMPLETE, xp, null, null, seconds);
    }
}
