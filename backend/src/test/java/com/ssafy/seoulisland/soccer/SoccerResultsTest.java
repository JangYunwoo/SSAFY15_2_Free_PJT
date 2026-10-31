package com.ssafy.seoulisland.soccer;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Random;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;

/** 3:3 축구 공통 경험치 · 시즌 점수: 승리 · 패배 · 무승부 · 중도 이탈 · 잠수 · 한 번만 정산. */
class SoccerResultsTest {
    final UUID match = UUID.randomUUID(), me = UUID.randomUUID();

    SoccerResults.Row row(boolean left, int inputs, int mine, int other, int humans, int goals) {
        return new SoccerResults.Row(me, "B", goals, 2, left, inputs, mine, other, humans, 180.0);
    }

    @Test
    void 승패와_골_태클로_경험치() {
        var win = SoccerResults.award(match, row(false, 100, 3, 1, 6, 2));
        assertThat(win.outcome()).isEqualTo(Outcome.WIN);
        assertThat(win.xp()).isEqualTo(14 + 4 + 2);
        assertThat(win.gameId()).isEqualTo("soccer");
        var draw = SoccerResults.award(match, row(false, 100, 1, 1, 6, 0));
        assertThat(draw.outcome()).isEqualTo(Outcome.COMPLETE);
        assertThat(draw.xp()).isEqualTo(9 + 2);
        var loss = SoccerResults.award(match, row(false, 100, 0, 2, 6, 0));
        assertThat(loss.outcome()).isEqualTo(Outcome.LOSS);
        assertThat(loss.xp()).isEqualTo(5 + 2);
        // 사람 둘뿐인 판(나머지 AI)은 승리 보너스 없음
        assertThat(SoccerResults.award(match, row(false, 100, 3, 1, 2, 0)).xp()).isEqualTo(9 + 2);
        assertThat(SoccerResults.seasonScore(row(false, 100, 3, 1, 6, 2))).isEqualTo(30 + 20 + 4);
    }

    @Test
    void 이탈과_잠수는_0() {
        var left = SoccerResults.award(match, row(true, 100, 3, 1, 6, 2));
        assertThat(left.xp()).isZero();
        assertThat(left.reason()).isEqualTo("left");
        var afk = SoccerResults.award(match, row(false, SoccerMatch.MIN_INPUTS - 1, 3, 1, 6, 0));
        assertThat(afk.xp()).isZero();
        assertThat(afk.reason()).isEqualTo("inactive");
        assertThat(SoccerResults.seasonScore(row(true, 100, 3, 1, 6, 2))).isZero();
    }

    @Test
    void 끝난_판_결과는_한_번만_나오고_모두_나간_판은_없다() {
        SoccerMatch m = new SoccerMatch("방", 6, 0, new Random(1));
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        m.join(a, "가", null, 0);
        m.join(b, "나", null, 0);
        m.startsAt = 1_000;
        m.endsAt = 61_000;
        m.phase = "playing";
        m.blue = 2;
        m.finishedAt = 61_000;
        m.phase = "finished";
        var rows = m.takeResults();
        assertThat(rows).hasSize(2);
        assertThat(rows).allSatisfy(r -> assertThat(r.seconds()).isEqualTo(60.0));
        assertThat(m.takeResults()).isEmpty();

        SoccerMatch abandoned = new SoccerMatch("방", 6, 0, new Random(1));
        abandoned.join(a, "가", null, 0);
        abandoned.startsAt = 1_000;
        abandoned.endsAt = 61_000;
        abandoned.finishedAt = 20_000;
        abandoned.phase = "finished";
        assertThat(abandoned.takeResults()).isEmpty();
    }
}
