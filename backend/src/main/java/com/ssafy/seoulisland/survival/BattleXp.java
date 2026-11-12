package com.ssafy.seoulisland.survival;

import java.util.UUID;

import com.ssafy.seoulisland.game.xp.GameMastery;
import com.ssafy.seoulisland.game.xp.GameXpService.Award;
import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;

/**
 * 배틀로얄 공통 숙련 경험치 (게임 id {@code battleroyale}, 3번 작업 3단계). 서버가 확정한 경기({@code BattleStore.finishedSnapshot})만.
 *
 * <ul>
 *   <li>경기 중에 나감 = 0 ({@code left}), {@value #MIN_ACTIVE_SECONDS}초 안에 피해도 못 주고 탈락 = 0 ({@code inactive})</li>
 *   <li>정상 참여는 순위 경험치 ({@link GameMastery#placementXp}, 1위 10 · 한 순위마다 -1 × 배율)</li>
 *   <li>참가자가 {@value #FULL_LOBBY}명보다 적으면 빈자리만큼 순위를 내려 센다 (2명 방 1위 = 8명 방 7위) — 친구끼리 작은 방 파밍 막기</li>
 *   <li>시즌 점수({@link #seasonScore}) = 순위 · 처치 · 생존 · 참가자 수</li>
 * </ul>
 * 봇 연습 경기는 저장하지 않으므로 여기 오지 않는다.
 */
public final class BattleXp {
    public static final String SOURCE = "BATTLE";
    public static final String GAME = "battleroyale";
    static final int MIN_ACTIVE_SECONDS = 30;
    /** 순위 보너스를 다 받는 참가자 수 */
    static final int FULL_LOBBY = 8;

    private BattleXp() {
    }

    public static Award award(UUID matchId, BattleStore.Row p, int participants) {
        String id = matchId.toString();
        Double seconds = p.survived();
        if (p.left()) return new Award(SOURCE, id, p.playerId(), GAME, Outcome.LOSS, 0, "left", null, seconds);
        if (p.survived() < MIN_ACTIVE_SECONDS && p.damage() <= 0 && p.kills() == 0)
            return new Award(SOURCE, id, p.playerId(), GAME, Outcome.LOSS, 0, "inactive", null, seconds);
        int xp = GameMastery.placementXp(p.placement() + Math.max(0, FULL_LOBBY - participants));
        boolean win = p.placement() == 1 && participants >= 2;
        boolean topHalf = p.placement() <= Math.max(1, participants / 2);
        Outcome outcome = win ? Outcome.WIN : topHalf ? Outcome.COMPLETE : Outcome.LOSS;
        return new Award(SOURCE, id, p.playerId(), GAME, outcome, xp, null, seasonScore(p, participants), seconds);
    }

    /** 에이전트끼리 가상 경기: 경험치 절반 · 시즌 점수 없음 · 출처 {@value #SIMULATED} (시즌 순위에서 뺀다) */
    public static final String SIMULATED = "BATTLE_SIM";
    public static Award simulated(UUID matchId, BattleStore.Row p, int participants) {
        Award a = award(matchId, p, participants);
        return new Award(SIMULATED, a.sourceId(), a.playerId(), a.gameId(), a.outcome(), a.xp() / 2, a.reason(), null, a.seconds());
    }

    /** 시즌 점수: (참가자 - 순위 + 1) × 100 + 처치 × 50 + 생존 초(최대 600). */
    public static int seasonScore(BattleStore.Row p, int participants) {
        return Math.max(0, participants - p.placement() + 1) * 100 + p.kills() * 50 + (int) Math.min(600, p.survived());
    }
}
