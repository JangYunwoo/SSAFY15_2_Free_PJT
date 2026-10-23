package com.ssafy.seoulisland.kart;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import java.util.UUID;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.json.JsonMapper;

/** 레이싱 리그 7단계: 옛 카트 기록 쓰기는 기본으로 410 (조회는 그대로). */
class KartRetiredTest {
    private final KartRaceController off = new KartRaceController(null, null, JsonMapper.builder().build(), false);

    @Test
    void legacyWritesAreGoneByDefault() {
        assertRetired(catchThrowableOfType(KartRaceException.class, () -> off.start(null, null)));
        assertRetired(catchThrowableOfType(KartRaceException.class, () -> off.submit(null, "k", "{}")));
        assertRetired(catchThrowableOfType(KartRaceException.class, () -> off.saveGhost(null, UUID.randomUUID(), null)));
    }

    private static void assertRetired(KartRaceException e) {
        assertThat(e).isNotNull();
        assertThat(e.status()).isEqualTo(410);
        assertThat(e.code()).isEqualTo(KartRaceException.KART_RETIRED);
    }
}
