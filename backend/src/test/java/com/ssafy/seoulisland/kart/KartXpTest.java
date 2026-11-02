package com.ssafy.seoulisland.kart;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;

/** 카트 공통 숙련 경험치: 성공 · 패배 · 중도 이탈 · 봇(AI) 판과 사람 멀티 판 차이. */
class KartXpTest {
    final UUID id = UUID.randomUUID(), me = UUID.randomUUID();

    @Test
    void 타임트라이얼은_AI_순위를_믿지_않고_완주와_최고기록만() {
        assertThat(KartXp.timeTrial(id, me, false, false, 90.0).xp()).isEqualTo(6);
        assertThat(KartXp.timeTrial(id, me, false, true, 90.0).xp()).isEqualTo(10);
        assertThat(KartXp.timeTrial(id, me, false, true, 90.0).outcome()).isEqualTo(Outcome.COMPLETE);
        assertThat(KartXp.timeTrial(id, me, true, false, null).outcome()).isEqualTo(Outcome.LOSS);
        assertThat(KartXp.timeTrial(id, me, true, false, null).xp()).isEqualTo(1);
        assertThat(KartXp.timeTrial(id, me, false, false, 90.0).gameId()).isEqualTo("kart");
        assertThat(KartXp.timeTrial(id, me, false, false, 90.0).sourceType()).isEqualTo(KartXp.TIME_TRIAL);
    }

    @Test
    void 멀티방은_순위_차등_이탈_0_혼자는_절반() {
        assertThat(KartXp.room(id, me, true, false, 1, 4, 80.0).xp()).isEqualTo(40);
        assertThat(KartXp.room(id, me, true, false, 1, 4, 80.0).outcome()).isEqualTo(Outcome.WIN);
        assertThat(KartXp.room(id, me, true, false, 2, 4, 80.0).xp()).isEqualTo(36);
        assertThat(KartXp.room(id, me, true, false, 8, 8, 80.0).xp()).isEqualTo(12);
        assertThat(KartXp.room(id, me, false, false, 0, 4, null).xp()).isZero();
        assertThat(KartXp.room(id, me, false, false, 0, 4, null).reason()).isEqualTo("dnf");
        assertThat(KartXp.room(id, me, false, false, 0, 4, null).outcome()).isEqualTo(Outcome.LOSS);
        assertThat(KartXp.room(id, me, false, true, 0, 4, null).xp()).isZero();
        assertThat(KartXp.room(id, me, false, true, 0, 4, null).reason()).isEqualTo("left");
        assertThat(KartXp.room(id, me, true, false, 1, 1, 80.0).xp()).isEqualTo(20);
        assertThat(KartXp.room(id, me, true, false, 1, 1, 80.0).outcome()).isEqualTo(Outcome.COMPLETE);
        // 사람 멀티 1위가 AI 상대 타임트라이얼 최고 기록보다 더 받는다
        assertThat(KartXp.room(id, me, true, false, 1, 4, 80.0).xp()).isGreaterThan(KartXp.timeTrial(id, me, false, true, 80.0).xp());
    }
}
