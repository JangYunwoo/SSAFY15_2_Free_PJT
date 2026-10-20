package com.ssafy.seoulisland.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 시스템 재시도 간격과 입력 이미지 하한의 기본값.
 *
 * <p>재시도 "횟수"는 max-system-retries 가 정하고, 여기서는 그 사이 "간격"만 본다.
 */
class GenerationPropertiesTest {

    private static GenerationProperties properties(Duration backoff, Duration max, int minSide) {
        return new GenerationProperties(Duration.ofDays(7), 1, 20, 2, 3,
                12_582_912L, 16_000_000L, minSide, backoff, max, "Hunyuan3D-2mv", "turbo", 0L, 200);
    }

    @Test
    @DisplayName("재시도 간격은 시도마다 두 배가 되고 상한에서 멈춘다")
    void 지수_증가와_상한() {
        GenerationProperties generation = properties(Duration.ofSeconds(10), Duration.ofSeconds(30), 64);

        assertThat(generation.systemRetryDelay(1)).isEqualTo(Duration.ofSeconds(10));
        assertThat(generation.systemRetryDelay(2)).isEqualTo(Duration.ofSeconds(20));
        assertThat(generation.systemRetryDelay(3)).isEqualTo(Duration.ofSeconds(30));
        assertThat(generation.systemRetryDelay(50)).isEqualTo(Duration.ofSeconds(30));
    }

    @Test
    @DisplayName("설정이 비어 있으면 안전한 기본값을 쓴다")
    void 기본값() {
        GenerationProperties generation = properties(null, null, 0);

        assertThat(generation.retryBackoff()).isEqualTo(Duration.ofSeconds(10));
        assertThat(generation.retryBackoffMax()).isEqualTo(Duration.ofMinutes(2));
        assertThat(generation.minImageSidePx()).isEqualTo(GenerationProperties.DEFAULT_MIN_IMAGE_SIDE_PX);
        assertThat(generation.systemRetryDelay(0)).isEqualTo(Duration.ofSeconds(10));
    }

    @Test
    @DisplayName("상한이 시작 간격보다 작으면 시작 간격으로 올린다")
    void 잘못된_상한() {
        GenerationProperties generation = properties(Duration.ofMinutes(5), Duration.ofSeconds(1), 64);

        assertThat(generation.retryBackoffMax()).isEqualTo(Duration.ofMinutes(5));
        assertThat(generation.systemRetryDelay(3)).isEqualTo(Duration.ofMinutes(5));
    }
}
