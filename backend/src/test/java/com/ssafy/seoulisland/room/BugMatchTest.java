package com.ssafy.seoulisland.room;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Random;
import java.util.UUID;

import org.junit.jupiter.api.Test;

/** 서버가 판정하는 벌레 잡기 규칙 */
class BugMatchTest {

    final UUID a = UUID.randomUUID();
    final UUID b = UUID.randomUUID();

    BugMatch match() {
        return new BugMatch(List.of(a, b), 1_000, 40_000, new Random(7));
    }

    /** 처음 나온 (무당벌레가 아닌) 벌레와 그 시각 */
    BugMatch.Bug firstGood(BugMatch m) {
        for (long t = 1_000; t < 41_000; t += 50) {
            for (BugMatch.Bug bug : m.advance(t)) {
                if (bug.kind() != BugMatch.Kind.LADY) {
                    return bug;
                }
            }
        }
        throw new AssertionError("벌레가 안 나옴");
    }

    @Test
    void 벌레는_시간에_맞춰_서버가_띄운다() {
        BugMatch m = match();
        assertThat(m.advance(1_000)).isEmpty();
        assertThat(m.advance(1_500)).hasSize(1);
        assertThat(m.advance(41_000)).isNotEmpty();
        assertThat(m.advance(99_000)).as("끝난 뒤에는 안 나옴").isEmpty();
    }

    @Test
    void 같은_벌레는_먼저_친_사람만_점수를_받는다() {
        BugMatch m = match();
        BugMatch.Bug bug = firstGood(m);
        long t = bug.spawnAt() + 100;
        BugMatch.Whack first = m.whack(a, bug.hole(), t);
        BugMatch.Whack second = m.whack(b, bug.hole(), t);
        assertThat(first.bug()).isEqualTo(bug);
        assertThat(first.score()).isEqualTo(bug.kind().points);
        assertThat(second.accepted()).isTrue();
        assertThat(second.bug()).as("이미 잡힘 → 헛스윙").isNull();
        assertThat(m.score(b)).isZero();
    }

    @Test
    void 빠른_연타와_경기_밖_망치질은_거절() {
        BugMatch m = match();
        BugMatch.Bug bug = firstGood(m);
        long t = bug.spawnAt() + 50;
        assertThat(m.whack(a, (bug.hole() + 1) % 9, t).accepted()).isTrue();
        assertThat(m.whack(a, bug.hole(), t + 10).accepted()).as("휘두르는 중").isFalse();
        assertThat(m.score(a)).isZero();
        assertThat(m.whack(a, bug.hole(), 500).accepted()).as("시작 전").isFalse();
        assertThat(m.whack(a, 0, 41_000).accepted()).as("끝난 뒤").isFalse();
        assertThat(m.whack(UUID.randomUUID(), 0, 5_000).accepted()).as("참가자 아님").isFalse();
        assertThat(m.whack(b, 9, 5_000).accepted()).as("없는 구멍").isFalse();
    }

    @Test
    void 내려간_벌레는_못_잡는다() {
        BugMatch m = match();
        BugMatch.Bug bug = firstGood(m);
        BugMatch.Whack w = m.whack(a, bug.hole(), bug.goneAt() + BugMatch.LATE_GRACE_MS + 1);
        // 같은 구멍에 새 벌레가 올라왔을 수는 있지만, 내려간 그 벌레는 아님
        assertThat(w.bug() == null || w.bug().id() != bug.id()).isTrue();
    }

    @Test
    void 무당벌레는_감점이지만_0점_아래로는_안_내려간다() {
        BugMatch m = match();
        for (long t = 1_000; t < 41_000; t += 50) {
            for (BugMatch.Bug bug : m.advance(t)) {
                if (bug.kind() == BugMatch.Kind.LADY) {
                    BugMatch.Whack w = m.whack(a, bug.hole(), bug.spawnAt() + 1);
                    assertThat(w.bug()).isEqualTo(bug);
                    assertThat(w.score()).isZero();
                    return;
                }
            }
        }
        throw new AssertionError("무당벌레가 안 나옴");
    }
}
