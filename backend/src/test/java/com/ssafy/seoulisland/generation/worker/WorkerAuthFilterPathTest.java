package com.ssafy.seoulisland.generation.worker;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** worker 인증 필터가 어느 경로에 걸리는지 (컨테이너 없이). 운영 nginx 는 /api 를 떼지 않고 넘긴다. */
class WorkerAuthFilterPathTest {

    private final WorkerAuthFilter filter = new WorkerAuthFilter(null, null);

    private boolean filtered(String uri) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", uri);
        return !filter.shouldNotFilter(request);
    }

    @Test
    @DisplayName("/internal/v1 과 /api/internal/v1 의 생성 · 사진 분석 worker 경로는 모두 worker 인증을 거친다")
    void 두_접두어_모두_인증() {
        assertThat(filtered("/internal/v1/generation-jobs/claim")).isTrue();
        assertThat(filtered("/api/internal/v1/generation-jobs/claim")).isTrue();
        assertThat(filtered("/internal/v1/vehicle-image-jobs/claim")).isTrue();
        assertThat(filtered("/api/internal/v1/vehicle-image-jobs/abc/heartbeat")).isTrue();
    }

    @Test
    @DisplayName("일반 사용자 API 는 worker 인증 필터를 타지 않는다")
    void 사용자_API_는_제외() {
        assertThat(filtered("/api/v1/generation-jobs")).isFalse();
        assertThat(filtered("/api/v1/vehicle-images/jobs/abc")).isFalse();
        assertThat(filtered("/api/internalx/v1/generation-jobs/claim")).isFalse();
    }
}
