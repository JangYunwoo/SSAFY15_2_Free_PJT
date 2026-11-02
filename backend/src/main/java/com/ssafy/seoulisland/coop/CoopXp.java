package com.ssafy.seoulisland.coop;

import java.util.UUID;

import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.game.xp.GameXpService;
import com.ssafy.seoulisland.game.xp.GameXpService.Award;
import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;

/**
 * 협동 건설(멀티) 공통 숙련 경험치 (게임 id {@code coopbuild}, 3번 작업 3단계).
 * 싱글 건설({@code construction})의 단계 검증용 경험치와 섞지 않으려고 게임 id 를 따로 둔다.
 *
 * <ul>
 *   <li>스스로 나감 = 0 ({@code left}), 기여 0 = 0 ({@code inactive}) — 기여도 없는 사용자는 정상 보상 없음</li>
 *   <li>완공(SUCCESS) · 교대 완료(SHIFT_COMPLETE): 10 + 기여 점수(최대 20). 완공은 WIN</li>
 *   <li>시간 초과 · 모두 나감: 패배 3 + 기여 절반(최대 10)</li>
 *   <li>기여 점수 = 납품 1 + 조립 2 ({@code CoopSession.Member.score}) — 시즌 점수로도 쓴다</li>
 * </ul>
 * sourceId = 서버 판 id (session). 같은 판 재정산은 {@code game_xp_grants} UNIQUE 로 0.
 */
@Component
public class CoopXp {
    public static final String SOURCE = "COOP_BUILD";
    public static final String GAME = "coopbuild";

    private final GameXpService gameXp;

    public CoopXp(GameXpService gameXp) {
        this.gameXp = gameXp;
    }

    @Transactional
    public void grant(Award award) {
        gameXp.grant(award);
    }

    static Award award(UUID sessionId, UUID playerId, CoopSession.Outcome outcome, CoopSession.Left left, int score, Double seconds) {
        String id = sessionId.toString();
        if (left == CoopSession.Left.VOLUNTARY) return new Award(SOURCE, id, playerId, GAME, Outcome.LOSS, 0, "left", null, seconds);
        if (score <= 0) return new Award(SOURCE, id, playerId, GAME, Outcome.LOSS, 0, "inactive", null, seconds);
        boolean done = outcome == CoopSession.Outcome.SUCCESS || outcome == CoopSession.Outcome.SHIFT_COMPLETE;
        if (done)
            return new Award(SOURCE, id, playerId, GAME, outcome == CoopSession.Outcome.SUCCESS ? Outcome.WIN : Outcome.COMPLETE,
                    10 + Math.min(20, score), null, score, seconds);
        return new Award(SOURCE, id, playerId, GAME, Outcome.LOSS, 3 + Math.min(10, score / 2), null, score, seconds);
    }
}
