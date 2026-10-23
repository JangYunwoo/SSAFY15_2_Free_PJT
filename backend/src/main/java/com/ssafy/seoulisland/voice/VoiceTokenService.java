package com.ssafy.seoulisland.voice;

import java.time.Clock;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

import io.livekit.server.AccessToken;
import io.livekit.server.CanPublish;
import io.livekit.server.CanPublishData;
import io.livekit.server.CanPublishSources;
import io.livekit.server.CanSubscribe;
import io.livekit.server.CanUpdateOwnMetadata;
import io.livekit.server.RoomJoin;
import io.livekit.server.RoomName;

/**
 * LiveKit 참가 토큰 발급.
 *
 * <p>참가자 identity · 이름 · 방 · 권한은 전부 서버가 정한다. 요청 본문은 읽지 않는다.
 * <ul>
 *   <li>identity: {@code player:<playerUuid>} — 로그인 회원의 안정 id (섬 WebSocket 의 접속마다 바뀌는 resident id 와 다름)</li>
 *   <li>name: 로그인 세션의 닉네임</li>
 *   <li>room: {@code app.voice.room-name}</li>
 *   <li>grant: 방 참가 · 마이크만 publish · subscribe. 카메라 · 화면 공유 · 데이터 · 메타데이터 변경 · 방 관리 없음</li>
 * </ul>
 * 토큰과 secret 은 로그에 남기지 않는다.
 */
@Service
@EnableConfigurationProperties(VoiceProperties.class)
public class VoiceTokenService {

    static final String MICROPHONE = "microphone";

    private final VoiceProperties props;
    private final Clock clock;
    private final VoiceRateLimiter limiter;

    @Autowired
    public VoiceTokenService(VoiceProperties props) {
        this(props, Clock.systemUTC());
    }

    VoiceTokenService(VoiceProperties props, Clock clock) {
        this.props = props;
        this.clock = clock;
        this.limiter = new VoiceRateLimiter(props.tokenLimit(), props.tokenWindow(), clock);
    }

    /** {@code 201} 응답 본문. secret 은 담지 않는다 */
    public record VoiceToken(String serverUrl, String participantToken, Instant expiresAt) {
    }

    /** LiveKit 참가자 identity. 섬 WebSocket profile 의 {@code vk} 와 같은 값 */
    public static String identityOf(PlayerPrincipal me) {
        return identityOf(me.playerId());
    }

    public static String identityOf(java.util.UUID playerId) {
        return "player:" + playerId;
    }

    public VoiceToken issue(PlayerPrincipal me) {
        if (!props.enabled()) {
            throw new ApiProblem(503, "VOICE_DISABLED", "보이스가 꺼져 있어요.");
        }
        if (!props.configured()) {
            throw new ApiProblem(503, "VOICE_NOT_CONFIGURED", "보이스 서버 설정이 아직 없어요.");
        }
        long retryAfter = limiter.acquire(me.playerId());
        if (retryAfter > 0) {
            throw new ApiProblem(429, "RATE_LIMITED", "보이스 연결 요청이 너무 잦아요. 잠시 뒤에 다시 해 주세요.",
                    Map.of("retryAfterSeconds", retryAfter));
        }
        Instant now = clock.instant();
        Instant expiresAt = now.plus(props.tokenTtl());
        AccessToken token = new AccessToken(props.apiKey(), props.apiSecret());
        token.setIdentity(identityOf(me));
        token.setName(me.nickname() == null ? "" : me.nickname());
        token.setNotBefore(Date.from(now));
        token.setExpiration(Date.from(expiresAt));
        token.addGrants(new RoomJoin(true), new RoomName(props.roomName()),
                new CanPublish(true), new CanPublishSources(List.of(MICROPHONE)), new CanSubscribe(true),
                new CanPublishData(false), new CanUpdateOwnMetadata(false));
        return new VoiceToken(props.url(), token.toJwt(), expiresAt);
    }

    @Scheduled(fixedDelayString = "${app.voice.sweep-ms:60000}")
    public void sweep() {
        limiter.sweep();
    }
}
