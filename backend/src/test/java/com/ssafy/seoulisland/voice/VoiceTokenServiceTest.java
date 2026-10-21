package com.ssafy.seoulisland.voice;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.UUID;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 보이스 토큰: 서버가 정한 identity · 방 · 최소 권한 · TTL · 발급 횟수 제한 (G1) */
class VoiceTokenServiceTest {

    static final String SECRET = "test-livekit-secret-0123456789abcdef";
    static final JsonMapper JSON = JsonMapper.builder().build();

    /** 테스트에서 시각을 직접 넘기는 시계 */
    static final class MutableClock extends Clock {
        Instant now = Instant.parse("2026-10-21T00:00:00Z");

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    static VoiceProperties props(boolean enabled, String url, Duration ttl, int limit) {
        return new VoiceProperties(enabled, url, "test-key", SECRET, "island-test", ttl, limit, Duration.ofMinutes(1));
    }

    static PlayerPrincipal member() {
        return new PlayerPrincipal(UUID.randomUUID(), UUID.randomUUID(), "주민하나");
    }

    /** JWT 를 풀고 서명을 직접 확인한다 (java-jwt 는 runtime 의존성이라 여기서는 쓰지 않는다) */
    static JsonNode decode(String jwt) throws Exception {
        String[] parts = jwt.split("\\.");
        assertThat(parts).hasSize(3);
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] expected = mac.doFinal((parts[0] + "." + parts[1]).getBytes(StandardCharsets.UTF_8));
        assertThat(MessageDigest.isEqual(expected, Base64.getUrlDecoder().decode(parts[2]))).as("서명").isTrue();
        assertThat(JSON.readTree(Base64.getUrlDecoder().decode(parts[0])).path("alg").stringValue()).isEqualTo("HS256");
        return JSON.readTree(Base64.getUrlDecoder().decode(parts[1]));
    }

    @Test
    @DisplayName("로그인 회원 토큰: identity·이름·방은 서버 값, 권한은 마이크 publish·subscribe 뿐")
    void 최소_권한_토큰() throws Exception {
        MutableClock clock = new MutableClock();
        VoiceTokenService service = new VoiceTokenService(props(true, "wss://voice.example", Duration.ofMinutes(10), 10), clock);
        PlayerPrincipal me = member();

        VoiceTokenService.VoiceToken token = service.issue(me);

        assertThat(token.serverUrl()).isEqualTo("wss://voice.example");
        assertThat(token.expiresAt()).isEqualTo(clock.now.plus(Duration.ofMinutes(10)));
        JsonNode claims = decode(token.participantToken());
        assertThat(claims.path("sub").stringValue()).isEqualTo("player:" + me.playerId());
        assertThat(claims.path("name").stringValue()).isEqualTo("주민하나");
        assertThat(claims.path("iss").stringValue()).isEqualTo("test-key");
        assertThat(claims.path("exp").asLong()).isEqualTo(token.expiresAt().getEpochSecond());
        assertThat(claims.path("exp").asLong() - claims.path("nbf").asLong()).isEqualTo(600);

        JsonNode video = claims.path("video");
        assertThat(video.path("roomJoin").asBoolean()).isTrue();
        assertThat(video.path("room").stringValue()).isEqualTo("island-test");
        assertThat(video.path("canPublish").asBoolean()).isTrue();
        assertThat(video.path("canSubscribe").asBoolean()).isTrue();
        assertThat(video.path("canPublishSources").size()).isEqualTo(1);
        assertThat(video.path("canPublishSources").get(0).stringValue()).isEqualTo("microphone");
        assertThat(video.path("canPublishData").asBoolean(true)).isFalse();
        assertThat(video.path("canUpdateOwnMetadata").asBoolean(true)).isFalse();
        for (String admin : new String[] {"roomAdmin", "roomCreate", "roomList", "roomRecord", "ingressAdmin", "hidden"}) {
            assertThat(video.path(admin).asBoolean(false)).as(admin).isFalse();
        }
        // secret 은 토큰·응답 어디에도 들어가지 않는다
        assertThat(token.toString()).doesNotContain(SECRET);
        assertThat(new String(Base64.getUrlDecoder().decode(token.participantToken().split("\\.")[1]), StandardCharsets.UTF_8))
                .doesNotContain(SECRET);
    }

    @Test
    @DisplayName("꺼져 있으면 VOICE_DISABLED, 켰는데 설정이 비면 VOICE_NOT_CONFIGURED (둘 다 503)")
    void 꺼짐과_설정_없음() {
        assertThatThrownBy(() -> new VoiceTokenService(props(false, "wss://voice.example", Duration.ofMinutes(10), 10)).issue(member()))
                .isInstanceOfSatisfying(ApiProblem.class, e -> {
                    assertThat(e.status()).isEqualTo(503);
                    assertThat(e.code()).isEqualTo("VOICE_DISABLED");
                });
        VoiceProperties missing = new VoiceProperties(true, "wss://voice.example", "", null, null, null, null, null);
        assertThat(missing.configured()).isFalse();
        assertThatThrownBy(() -> new VoiceTokenService(missing).issue(member()))
                .isInstanceOfSatisfying(ApiProblem.class, e -> assertThat(e.code()).isEqualTo("VOICE_NOT_CONFIGURED"));
        // 아무것도 안 넣으면 꺼짐 · 기본 방 · 10분
        VoiceProperties defaults = new VoiceProperties(null, null, null, null, null, null, null, null);
        assertThat(defaults.enabled()).isFalse();
        assertThat(defaults.roomName()).isEqualTo("seoul-island-world");
        assertThat(defaults.tokenTtl()).isEqualTo(Duration.ofMinutes(10));
    }

    @Test
    @DisplayName("TTL 경계: 1분·1시간은 허용, 그 밖은 설정 오류")
    void TTL_경계() {
        assertThat(props(true, null, Duration.ofMinutes(1), 1).tokenTtl()).isEqualTo(Duration.ofMinutes(1));
        assertThat(props(true, null, Duration.ofHours(1), 1).tokenTtl()).isEqualTo(Duration.ofHours(1));
        assertThatThrownBy(() -> props(true, null, Duration.ofSeconds(59), 1)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> props(true, null, Duration.ofMinutes(61), 1)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> props(true, "https://voice.example", Duration.ofMinutes(10), 1))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new VoiceProperties(true, null, null, null, "bad room!", null, null, null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("발급 횟수 제한: 창 안에서 limit 을 넘으면 429, 창이 지나면 다시 허용, 회원끼리는 따로 센다")
    void 발급_횟수_제한() {
        MutableClock clock = new MutableClock();
        VoiceTokenService service = new VoiceTokenService(props(true, "wss://voice.example", Duration.ofMinutes(10), 3), clock);
        PlayerPrincipal me = member();
        for (int i = 0; i < 3; i++) {
            service.issue(me);
        }
        clock.now = clock.now.plusSeconds(20);
        assertThatThrownBy(() -> service.issue(me)).isInstanceOfSatisfying(ApiProblem.class, e -> {
            assertThat(e.status()).isEqualTo(429);
            assertThat(e.code()).isEqualTo("RATE_LIMITED");
        });
        service.issue(member()); // 다른 회원은 영향 없음

        clock.now = clock.now.plusSeconds(40); // 창(1분) 끝
        assertThat(service.issue(me).participantToken()).isNotBlank();
    }

    @Test
    @DisplayName("끝난 창은 정리되고, 설정 toString 에 secret 이 없다")
    void 정리와_toString() {
        MutableClock clock = new MutableClock();
        VoiceRateLimiter limiter = new VoiceRateLimiter(2, Duration.ofMinutes(1), clock);
        limiter.acquire(UUID.randomUUID());
        limiter.acquire(UUID.randomUUID());
        assertThat(limiter.size()).isEqualTo(2);
        clock.now = clock.now.plusSeconds(61);
        limiter.sweep();
        assertThat(limiter.size()).isZero();

        assertThat(props(true, "wss://voice.example", Duration.ofMinutes(10), 1).toString())
                .doesNotContain(SECRET).doesNotContain("test-key");
    }
}
