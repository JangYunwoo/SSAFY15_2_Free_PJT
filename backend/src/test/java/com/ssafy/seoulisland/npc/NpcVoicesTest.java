package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 4번 작업 2단계: 6인방 목소리 프로필 (npc/voices.json) */
class NpcVoicesTest {

    static final java.util.List<String> SIX = java.util.List.of("seohyun", "yujin", "dohyun", "woojoo", "seoa", "jinuk");

    @Test
    @DisplayName("6명 모두 프로필이 있고 서버 pitch 는 0.88~1.12 (멀면 기계음) · 브라우저 값 범위 · sample 은 80자 안")
    void 여섯_명_범위() {
        assertThat(NpcVoices.ALL.keySet()).containsExactlyInAnyOrderElementsOf(SIX);
        NpcVoices.ALL.forEach((code, p) -> {
            assertThat(p.sample()).as(code).isNotBlank().hasSizeLessThanOrEqualTo(NpcAdminController.PREVIEW_MAX);
            assertThat(p.server().pitch()).as(code).isBetween(0.88, 1.12);
            assertThat(p.server().speed()).as(code).isBetween(0.8, 1.25);
            assertThat(p.browser().prefer()).as(code).isNotEmpty();
            assertThat(p.browser().pitch()).as(code).isBetween(0.0, 2.0);
            assertThat(p.browser().pitchIfNoMatch()).as(code).isBetween(0.0, 2.0);
            assertThat(p.browser().rate()).as(code).isBetween(0.5, 2.0);
            p.moods().forEach(m -> {
                assertThat(m.from()).as(code).matches("\\d\\d:\\d\\d");
                assertThat(m.to()).as(code).matches("\\d\\d:\\d\\d");
                assertThat(m.rate()).as(code).isBetween(0.5, 2.0);
                assertThat(m.pitch()).as(code).isBetween(0.0, 2.0);
            });
        });
    }

    @Test
    @DisplayName("server(code) 는 프로필 값 · 모르는 주민은 empty · 화면용 RAW 에 설명 칸 없음")
    void 찾기() {
        assertThat(NpcVoices.server("seohyun")).contains(new NpcPersonas.Voice(1.05, 1.10));
        assertThat(NpcVoices.server("nobody")).isEmpty();
        assertThat(NpcVoices.server(null)).isEmpty();
        assertThat(NpcVoices.RAW).containsOnlyKeys("voices");
    }
}
