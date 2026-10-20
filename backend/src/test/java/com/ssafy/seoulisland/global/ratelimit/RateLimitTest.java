package com.ssafy.seoulisland.global.ratelimit;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.TestPropertySource;

import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 호출 빈도 제한.
 *
 * <p>생성 횟수 제한(3단계)과는 층이 다르다. 그쪽은 "자동차를 몇 대 만들 수 있나"라는
 * 업무 규칙이고, 이쪽은 "초당 몇 번 두드릴 수 있나"라는 보호 장치다.
 *
 * <p>상한을 5, 창을 1초로 낮춰서 실제로 넘겨 본다. 다른 테스트는 test 프로필의 큰 값을
 * 쓰므로 영향을 받지 않는다. 창이 짧아야 "지나면 다시 된다"까지 확인할 수 있다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
@TestPropertySource(properties = {
        "app.rate-limit.max-requests=5",
        "app.rate-limit.max-read-requests=20",
        "app.rate-limit.window=1s"
})
class RateLimitTest {

    private static final long WINDOW_MS = 1000;

    @Value("${local.server.port}")
    private int port;

    private ApiClient api;

    @BeforeEach
    void freshWindow() throws InterruptedException {
        // 고정 창이라 창 하나를 통째로 쉬면 계수기가 반드시 리셋된다.
        // 이 테스트가 로그인에 쓰는 호출도 같은 IP 바구니에 들어가기 때문에 필요하다.
        Thread.sleep(WINDOW_MS + 200);
        api = new ApiClient(port);
    }

    @Test
    @DisplayName("상태 변경 요청을 상한보다 많이 보내면 429 로 막는다")
    void 과도한_요청은_429() {
        String session = api.newSession();

        Res limited = floodUntilLimited(session);

        assertThat(limited).as("상한을 넘겼는데도 통과하면 보호 장치가 없는 것이다").isNotNull();
        assertThat(limited.status()).isEqualTo(429);
        assertThat(limited.code()).isEqualTo("RATE_LIMITED");
    }

    @Test
    @DisplayName("막을 때 언제 다시 시도할지 알려 준다")
    void 재시도_시각을_알려준다() {
        String session = api.newSession();

        Res limited = floodUntilLimited(session);

        assertThat(limited).isNotNull();
        assertThat(limited.body()).containsKeys("code", "message", "requestId", "details");
        assertThat(limited.details()).containsKey("retryAfterSeconds");
        assertThat(((Number) limited.details().get("retryAfterSeconds")).longValue()).isPositive();
    }

    @Test
    @DisplayName("창이 지나면 다시 받아 준다")
    void 창이_지나면_풀린다() throws InterruptedException {
        String session = api.newSession();
        assertThat(floodUntilLimited(session)).isNotNull();

        Thread.sleep(WINDOW_MS + 200);
        Res afterWindow = presign(session, "recovered");

        assertThat(afterWindow.status()).as("영구 차단이 아니라 일시 제한이어야 한다").isNotEqualTo(429);
    }

    @Test
    @DisplayName("조회는 쓰기 상한과 따로 센다")
    void 조회는_쓰기_상한에_걸리지_않는다() {
        String session = api.newSession();

        int lastStatus = 0;
        for (int i = 0; i < 15; i++) {
            lastStatus = api.send("GET", "/api/v1/me", null, session).status();
        }

        assertThat(lastStatus).as("상태 폴링은 정상 사용 방식이라 쓰기 상한(5)으로 막으면 안 된다").isEqualTo(200);
        assertThat(presign(session, "after-reads").status()).as("조회가 쓰기 바구니를 쓰지 않는다").isNotEqualTo(429);
    }

    @Test
    @DisplayName("조회도 폭주하면 429 로 막고, 창이 지나면 다시 받는다")
    void 조회_폭주는_막고_복구한다() throws InterruptedException {
        String session = api.newSession();

        Res limited = null;
        for (int i = 0; i < 40 && limited == null; i++) {
            Res res = api.send("GET", "/api/v1/me", null, session);
            if (res.status() == 429) {
                limited = res;
            }
        }
        assertThat(limited).as("폴링 폭주가 그대로 DB 로 가면 안 된다").isNotNull();
        assertThat(limited.code()).isEqualTo("RATE_LIMITED");
        assertThat(presign(session, "write-still-ok").status()).as("조회 폭주가 쓰기를 막지 않는다").isNotEqualTo(429);

        Thread.sleep(WINDOW_MS + 200);
        assertThat(api.send("GET", "/api/v1/me", null, session).status()).isEqualTo(200);
    }

    private Res floodUntilLimited(String session) {
        for (int i = 0; i < 20; i++) {
            Res response = presign(session, "flood" + i);
            if (response.status() == 429) {
                return response;
            }
        }
        return null;
    }

    private Res presign(String session, String salt) {
        return api.send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", 100,
                "checksum", ApiClient.sha256(salt.getBytes())), session);
    }
}
