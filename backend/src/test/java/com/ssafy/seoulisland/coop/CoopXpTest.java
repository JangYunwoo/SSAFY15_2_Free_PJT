package com.ssafy.seoulisland.coop;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;

/** 협동 건설 공통 경험치: 완공 · 실패 · 중도 이탈 · 기여 0. */
class CoopXpTest {
    final UUID session = UUID.randomUUID(), me = UUID.randomUUID();

    @Test
    void 완공은_기여만큼_실패는_소량() {
        var win = CoopXp.award(session, me, CoopSession.Outcome.SUCCESS, CoopSession.Left.NONE, 12, 400.0);
        assertThat(win.outcome()).isEqualTo(Outcome.WIN);
        assertThat(win.xp()).isEqualTo(22);
        assertThat(win.gameId()).isEqualTo("coopbuild");
        assertThat(CoopXp.award(session, me, CoopSession.Outcome.SUCCESS, CoopSession.Left.NONE, 90, 400.0).xp()).isEqualTo(30);
        assertThat(CoopXp.award(session, me, CoopSession.Outcome.SHIFT_COMPLETE, CoopSession.Left.NONE, 5, 400.0).outcome())
                .isEqualTo(Outcome.COMPLETE);
        var timeout = CoopXp.award(session, me, CoopSession.Outcome.TIMEOUT, CoopSession.Left.NONE, 12, 400.0);
        assertThat(timeout.outcome()).isEqualTo(Outcome.LOSS);
        assertThat(timeout.xp()).isEqualTo(9);
        // 끊긴(GRACE) 사람도 기여만큼은 인정
        assertThat(CoopXp.award(session, me, CoopSession.Outcome.SUCCESS, CoopSession.Left.GRACE, 4, 200.0).xp()).isEqualTo(14);
    }

    @Test
    void 스스로_나가거나_기여가_없으면_0() {
        var left = CoopXp.award(session, me, CoopSession.Outcome.SUCCESS, CoopSession.Left.VOLUNTARY, 30, 100.0);
        assertThat(left.xp()).isZero();
        assertThat(left.reason()).isEqualTo("left");
        var idle = CoopXp.award(session, me, CoopSession.Outcome.SUCCESS, CoopSession.Left.NONE, 0, 400.0);
        assertThat(idle.xp()).isZero();
        assertThat(idle.reason()).isEqualTo("inactive");
        // 판이 안 끝난 채 먼저 나간 결과(교대) = 패배 취급
        assertThat(CoopXp.award(session, me, null, CoopSession.Left.GRACE, 6, 100.0).outcome()).isEqualTo(Outcome.LOSS);
    }
}
