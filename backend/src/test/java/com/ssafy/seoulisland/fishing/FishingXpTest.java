package com.ssafy.seoulisland.fishing;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import org.junit.jupiter.api.Test;

class FishingXpTest {
    final UUID cast = UUID.randomUUID(), me = UUID.randomUUID();

    @Test
    void 마리당_2_월척과_희귀_어종_보너스() {
        assertThat(FishingXp.caught(cast, me, 6, 5).xp()).isEqualTo(2);
        assertThat(FishingXp.caught(cast, me, 30, 30).xp()).isEqualTo(4);
        assertThat(FishingXp.caught(cast, me, 25, 60).xp()).isEqualTo(4);
        assertThat(FishingXp.caught(cast, me, 45, 80).xp()).isEqualTo(6);
        assertThat(FishingXp.caught(cast, me, 45, 80).gameId()).isEqualTo("fish");
        assertThat(FishingXp.caught(cast, me, 45, 80).sourceId()).isEqualTo(cast.toString());
    }
}
