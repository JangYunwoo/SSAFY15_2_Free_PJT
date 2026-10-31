package com.ssafy.seoulisland.survival;

import java.util.UUID;

import com.ssafy.seoulisland.game.xp.GameXpService.Award;
import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;

/**
 * 배틀로얄 공통 숙련 경험치 (게임 id {@code battleroyale}, 3번 작업 3단계). 서버가 확정한 경기({@code BattleStore.finishedSnapshot})만.
 *
 * <ul>
 *   <li>경기 중에 나감 = 0 ({@code left}), {@value #MIN_ACTIVE_SECONDS}초 안에 피해도 못 주고 탈락 = 0 ({@code inactive})</li>
 *   <li>정상 참여 기본 6 + 생존 30초마다 1 (최대 8) + 처치 2 씩 (최대 8)</li>
 *   <li>1위 +12 (WIN), 상위 절반 +5. 참가자가 {@value #FULL_LOBBY}명보다 적으면 순위 보너스를 비율로 줄인다</li>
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
        int xp = 6 + Math.min(8, (int) (p.survived() / 30)) + Math.min(8, p.kills() * 2);
        double lobby = Math.min(1.0, Math.max(0, participants) / (double) FULL_LOBBY);
        boolean win = p.placement() == 1 && participants >= 2;
        boolean topHalf = p.placement() <= Math.max(1, participants / 2);
        if (win) xp += (int) Math.round(12 * lobby);
        else if (topHalf) xp += (int) Math.round(5 * lobby);
        Outcome outcome = win ? Outcome.WIN : topHalf ? Outcome.COMPLETE : Outcome.LOSS;
        return new Award(SOURCE, id, p.playerId(), GAME, outcome, xp, null, seasonScore(p, participants), seconds);
    }

    /** 시즌 점수: (참가자 - 순위 + 1) × 100 + 처치 × 50 + 생존 초(최대 600). */
    public static int seasonScore(BattleStore.Row p, int participants) {
        return Math.max(0, participants - p.placement() + 1) * 100 + p.kills() * 50 + (int) Math.min(600, p.survived());
    }
}
