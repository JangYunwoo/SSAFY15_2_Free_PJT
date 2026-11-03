package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** 1101 #9 필드 낚시 "!" 연타 표 · 불가능한 연타 결과 거절 */
class FishingHookTest {
    @Test
    void higher_grades_need_more_presses_with_a_slightly_longer_window() {
        var c = FishingRules.hook("C", 0.1);
        var b = FishingRules.hook("B", 0.4);
        var a = FishingRules.hook("A", 0.6);
        var s = FishingRules.hook("S", 0.8);
        var legend = FishingRules.hook("S+", 0.95);
        assertThat(c.presses()).isLessThan(b.presses());
        assertThat(b.presses()).isLessThan(a.presses());
        assertThat(a.presses()).isLessThan(s.presses());
        assertThat(s.presses()).isLessThan(legend.presses());
        assertThat(c.windowMs()).isLessThanOrEqualTo(legend.windowMs());
        // 등급이 없는 예전 물고기: 난이도로 4~9번
        assertThat(FishingRules.hook(null, 0).presses()).isEqualTo(4);
        assertThat(FishingRules.hook(null, 1).presses()).isEqualTo(9);
        // 사람이 할 수 있는 속도: 가장 어려운 등급도 시간 안에 MAX 속도의 절반 이하로 가능
        assertThat(legend.presses() * 1000.0 / legend.windowMs()).isLessThan(FishingRules.MAX_MASH_PER_SECOND / 2);
    }

    @Test
    void impossible_mash_results_are_rejected() {
        var hook = FishingRules.hook("A", 0.6); // 12번 · 2.6초
        assertThat(hook.accepts(12, 1200)).isTrue();
        assertThat(hook.accepts(11, 1200)).as("too few presses").isFalse();
        assertThat(hook.accepts(12, 100)).as("faster than a human").isFalse();
        assertThat(hook.accepts(60, 1200)).as("more presses than possible in that time").isFalse();
        assertThat(hook.accepts(12, 4000)).as("after the window").isFalse();
        assertThat(hook.accepts(null, 1200)).isFalse();
        assertThat(hook.accepts(12, null)).isFalse();
        assertThat(hook.accepts(12, (int) hook.fastestMs())).isTrue();
    }
}
