package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** 방 참가 외형(내 디자인 색 · 무늬): 다른 참가자 화면에 같은 모습. 외형만 · 잘못된 값은 버림 (레이싱 경험 4단계). */
class RacingRoomLiveryTest {
    static final Map<String, Integer> BALANCED = Map.of("topSpeed", 40, "acceleration", 40, "cornering", 40, "braking", 40, "control", 40);

    @Test
    void validLiveryIsSharedForDrawnAndRandomPaintedBaseCars() {
        Map<String, Object> look = Map.of("color", 0x2266dd, "accent", 0xffffff, "pattern", Map.of("kind", "stripes", "color", 0xffd23f, "scale", 1.5));
        var drawn = RacingRoomService.car("gold", Map.of("carId", "gt4-media-blue", "carKey", "drawn:" + java.util.UUID.randomUUID(), "stats", BALANCED, "livery", look));
        assertThat(drawn.livery()).containsEntry("color", 0x2266dd).containsEntry("accent", 0xffffff);
        assertThat(drawn.livery().get("pattern")).isEqualTo(Map.of("kind", "stripes", "color", 0xffd23f, "scale", 1.5));
        // 기본 차량도 클릭할 때 뽑은 도색을 다른 참가자에게 공유한다.
        var plain = RacingRoomService.car("gold", Map.of("carId", "gt4-media-blue", "carKey", "default", "stats", BALANCED, "livery", look));
        assertThat(plain.livery()).containsEntry("color", 0x2266dd).containsEntry("accent", 0xffffff);
    }

    @Test
    void roomsUseClassDefaultAssistOnly() {
        var ok = RacingRoomService.car("diamond", Map.of("carId", "f1-haas", "carKey", "default", "stats", BALANCED, "assistProfile", "F1_RAW"));
        assertThat(ok.carId()).isEqualTo("f1-haas");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> RacingRoomService.car("diamond", Map.of("carId", "f1-haas", "carKey", "default", "stats", BALANCED, "assistProfile", "F1_PRACTICE_EASY")))
                .isInstanceOf(RacingLeagueException.class);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> RacingRoomService.car("silver", Map.of("carId", "kart-red", "carKey", "default", "stats", BALANCED, "assistProfile", "GT4_BALANCED")))
                .isInstanceOf(RacingLeagueException.class);
    }

    @Test
    void badLiveryValuesAreDroppedNotTrusted() {
        assertThat(RacingRoomService.livery(Map.of("color", -1))).isNull();
        assertThat(RacingRoomService.livery(Map.of("color", 0x1000000))).isNull();
        assertThat(RacingRoomService.livery(Map.of("color", 1.5))).isNull();
        assertThat(RacingRoomService.livery("red")).isNull();
        assertThat(RacingRoomService.livery(List.of(1, 2))).isNull();
        // 모르는 무늬 · 이상한 scale 은 무늬만 빼거나 범위로
        Map<String, Object> raw = new LinkedHashMap<>();
        raw.put("color", 0x112233);
        raw.put("pattern", Map.of("kind", "<script>", "color", 0x000000));
        assertThat(RacingRoomService.livery(raw)).isEqualTo(Map.of("color", 0x112233));
        raw.put("pattern", Map.of("kind", "dots", "color", 0x000000, "scale", 99));
        assertThat(((Map<?, ?>) RacingRoomService.livery(raw).get("pattern")).get("scale")).isEqualTo(4.0);
        // 성능 값처럼 보이는 키를 섞어도 외형 키만 남는다
        raw.put("topSpeed", 999);
        assertThat(RacingRoomService.livery(raw)).containsOnlyKeys("color", "pattern");
    }
}
