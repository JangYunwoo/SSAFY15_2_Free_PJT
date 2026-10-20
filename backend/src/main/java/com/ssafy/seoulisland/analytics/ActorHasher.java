package com.ssafy.seoulisland.analytics;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.UUID;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * player id -> 익명 식별자.
 *
 * <p>평범한 SHA-256 이 아니라 HMAC 인 이유: player id 는 UUID 라 경우의 수가 많지만, DB 를
 * 함께 가진 사람은 모든 id 를 해시해 보는 것만으로 되돌릴 수 있다. 서버 비밀값을 섞으면
 * 분석 테이블만 빠져나가도 누구인지 알 수 없다. 같은 사용자는 항상 같은 값이 나와
 * "같은 사람이 생성부터 운전까지 갔나"는 셀 수 있다.
 *
 * <p>비밀값이 비어 있으면 프로세스마다 임의 키를 만든다. 익명성은 지켜지지만 재기동하면
 * 같은 사용자가 다른 값이 되므로 경고를 남긴다.
 */
@Component
public class ActorHasher {

    private static final Logger log = LoggerFactory.getLogger(ActorHasher.class);
    private static final String ALGORITHM = "HmacSHA256";

    private final SecretKeySpec key;

    @Autowired
    public ActorHasher(AnalyticsProperties properties) {
        this(properties.actorSecret());
    }

    ActorHasher(String secret) {
        byte[] material;
        if (secret == null || secret.isBlank()) {
            log.warn("app.analytics.actor-secret 이 비어 있어 임시 키를 씁니다. 재기동하면 익명 식별자가 바뀝니다.");
            material = new byte[32];
            new SecureRandom().nextBytes(material);
        } else {
            material = secret.getBytes(StandardCharsets.UTF_8);
        }
        this.key = new SecretKeySpec(material, ALGORITHM);
    }

    /** 소문자 hex 64자리 ({@code ck_analytics_event_actor_hash}). */
    public String hash(UUID playerId) {
        if (playerId == null) {
            throw new IllegalArgumentException("playerId 는 필수다");
        }
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(key);
            return HexFormat.of().formatHex(mac.doFinal(playerId.toString().getBytes(StandardCharsets.US_ASCII)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC-SHA256 을 쓸 수 없습니다", e);
        }
    }
}
