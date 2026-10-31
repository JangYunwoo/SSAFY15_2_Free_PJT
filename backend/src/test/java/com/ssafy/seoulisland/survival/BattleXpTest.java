package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;

/** 배틀로얄 공통 경험치: 승리 · 패배 · 중도 이탈 · 잠수. */
class BattleXpTest {
    final UUID match = UUID.randomUUID(), me = UUID.randomUUID();

    @Test
    void 정상_종료는_순위_점수로() {
        var win = BattleXp.award(match, new BattleStore.Row(me, 1, 3, 400, 300), 8);
        assertThat(win.outcome()).isEqualTo(Outcome.WIN);
        assertThat(win.xp()).isEqualTo(40);
        assertThat(win.gameId()).isEqualTo("battleroyale");
        assertThat(win.sourceId()).isEqualTo(match.toString());
        var mid = BattleXp.award(match, new BattleStore.Row(me, 3, 1, 100, 120), 8);
        assertThat(mid.outcome()).isEqualTo(Outcome.COMPLETE);
        assertThat(mid.xp()).isEqualTo(32);
        var loss = BattleXp.award(match, new BattleStore.Row(me, 8, 0, 10, 40), 8);
        assertThat(loss.outcome()).isEqualTo(Outcome.LOSS);
        assertThat(loss.xp()).isEqualTo(12);
        assertThat(win.xp()).isGreaterThan(loss.xp());
    }

    @Test
    void 나가거나_잠수면_0() {
        var left = BattleXp.award(match, new BattleStore.Row(me, 2, 3, 400, 300, true), 8);
        assertThat(left.xp()).isZero();
        assertThat(left.reason()).isEqualTo("left");
        var afk = BattleXp.award(match, new BattleStore.Row(me, 8, 0, 0, 12), 8);
        assertThat(afk.xp()).isZero();
        assertThat(afk.reason()).isEqualTo("inactive");
    }

    @Test
    void 작은_방은_빈자리만큼_순위를_내려_세고_시즌_점수는_참가자_수를_본다() {
        var duel = BattleXp.award(match, new BattleStore.Row(me, 1, 1, 50, 60), 2);
        // 2명 방 1위 = 8명 방 7위 (4점)
        assertThat(duel.xp()).isEqualTo(16);
        assertThat(BattleXp.seasonScore(new BattleStore.Row(me, 1, 2, 0, 200), 8))
                .isGreaterThan(BattleXp.seasonScore(new BattleStore.Row(me, 1, 2, 0, 200), 2));
    }
}
