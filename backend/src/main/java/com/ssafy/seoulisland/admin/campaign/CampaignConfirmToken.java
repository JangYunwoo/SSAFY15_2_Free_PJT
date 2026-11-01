package com.ssafy.seoulisland.admin.campaign;

import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 캠페인 실행 확인 토큰 (9번 2-c 보강 1). 미리보기가 보여 준 "N명 · 총 X냥" 을 본 그 관리자만 10분 안에 실행할 수 있게 한다.
 *
 * <p>토큰 = {@code <expiresAt 초>.<base64url(HMAC-SHA256(secret, campaignId|amount|count|total|adminPlayerId|expiresAt))>}.
 * DB 에 저장하지 않는다 (무상태). 실행 때 서버가 지금 캠페인 금액 · 세션 관리자 · 화면이 보낸 인원으로 다시 계산해 상수 시간 비교한다.
 *
 * <p>비밀은 {@code app.admin.confirm-secret}. 비어 있으면 기동 때 무작위로 만든다 (재시작하면 미리보기를 다시 해야 함).
 */
@Component
public class CampaignConfirmToken {

    private static final Logger log = LoggerFactory.getLogger(CampaignConfirmToken.class);
    static final Duration TTL = Duration.ofMinutes(10);
    private static final String ALG = "HmacSHA256";

    private final byte[] secret;

    public CampaignConfirmToken(@Value("${app.admin.confirm-secret:}") String configured) {
        if (configured == null || configured.isBlank()) {
            byte[] random = new byte[32];
            new SecureRandom().nextBytes(random);
            this.secret = random;
            log.warn("event=admin_confirm_secret_missing app.admin.confirm-secret 가 비어 있어 기동 때 무작위 비밀을 씁니다."
                    + " 서버를 다시 켜거나 여러 대면 캠페인 미리보기를 다시 해야 합니다.");
        } else {
            this.secret = configured.getBytes(StandardCharsets.UTF_8);
            if (this.secret.length < 32) {
                log.warn("event=admin_confirm_secret_short app.admin.confirm-secret 가 32바이트보다 짧습니다.");
            }
        }
    }

    public record Issued(String token, Instant expiresAt) {}

    public Issued issue(UUID campaignId, long amount, long count, UUID admin) {
        return issue(campaignId, amount, count, admin, Instant.now().plus(TTL));
    }

    /** 만료 시각을 정해서 발급 (테스트에서 만료 토큰을 만들 때도 씀) */
    Issued issue(UUID campaignId, long amount, long count, UUID admin, Instant expiresAt) {
        long exp = expiresAt.getEpochSecond();
        String mac = Base64.getUrlEncoder().withoutPadding().encodeToString(mac(campaignId, amount, count, admin, exp));
        return new Issued(exp + "." + mac, Instant.ofEpochSecond(exp));
    }

    /** 토큰이 이 캠페인 · 금액 · 인원 · 관리자에 대해 이 서버가 발급했고 아직 안 끝났으면 true */
    public boolean verify(String token, UUID campaignId, long amount, long count, UUID admin) {
        if (token == null || token.length() > 200) {
            return false;
        }
        int dot = token.indexOf('.');
        if (dot <= 0) {
            return false;
        }
        long exp;
        byte[] given;
        try {
            exp = Long.parseLong(token.substring(0, dot));
            given = Base64.getUrlDecoder().decode(token.substring(dot + 1));
        } catch (IllegalArgumentException e) {
            return false;
        }
        byte[] expected = mac(campaignId, amount, count, admin, exp);
        boolean same = MessageDigest.isEqual(expected, given);
        return same && Instant.now().getEpochSecond() < exp;
    }

    private byte[] mac(UUID campaignId, long amount, long count, UUID admin, long exp) {
        String total = multiply(amount, count);
        String data = campaignId + "|" + amount + "|" + count + "|" + total + "|" + admin + "|" + exp;
        try {
            Mac mac = Mac.getInstance(ALG);
            mac.init(new SecretKeySpec(secret, ALG));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException | InvalidKeyException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String multiply(long amount, long count) {
        try {
            return Long.toString(Math.multiplyExact(amount, count));
        } catch (ArithmeticException e) {
            return "overflow";
        }
    }
}
