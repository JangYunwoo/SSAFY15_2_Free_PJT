package com.ssafy.seoulisland.island;

import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.UUID;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * 섬 공개 번호 (서버 다듬기 S1, 설계 A-2). 프로세스를 다시 켜도 · blue/green 이 바뀌어도 같은 사람은 같은 번호.
 *
 * <ul>
 *   <li>회원: {@code "m" + base36(HMAC(비밀, playerId))[:10]} — 매번 같다. HMAC 이라 번호로 playerId 를 거꾸로 못 구한다</li>
 *   <li>손님: {@code "g" + 무작위 10자}. 처음 {@code welcome} 때 서명한 resumeToken 을 주고, 브라우저가 sessionStorage 에 두었다가
 *       다시 붙을 때 {@code hello.rt} 로 보내면 같은 번호를 돌려준다 (1시간 만료 · guestKey 가 있으면 같아야 함)</li>
 * </ul>
 *
 * <p>비밀은 {@code ISLAND_RESUME_SECRET}. 두 프로세스가 같은 값을 써야 배포 전환 뒤에도 같은 번호다.
 */
final class IslandIds {

    static final long GUEST_TOKEN_TTL_MS = 60 * 60 * 1000L;
    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder B64D = Base64.getUrlDecoder();

    private final byte[] secret;
    private final SecureRandom random = new SecureRandom();

    IslandIds(String secret) {
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
    }

    /** 회원의 공개 번호 (같은 비밀이면 언제나 같음) */
    String member(UUID playerId) {
        return "m" + base36(hmac("member:" + playerId), 10);
    }

    /** 새 손님 공개 번호 */
    String newGuest() {
        byte[] b = new byte[8];
        random.nextBytes(b);
        return "g" + base36(b, 10);
    }

    /** 손님이 다시 붙을 때 낼 표: base64url(id|guestKey|만료) . base64url(HMAC) */
    String guestToken(String id, UUID guestKey, long now) {
        String body = id + "|" + (guestKey == null ? "" : guestKey) + "|" + (now + GUEST_TOKEN_TTL_MS);
        return B64.encodeToString(body.getBytes(StandardCharsets.UTF_8)) + "." + B64.encodeToString(hmac("guest:" + body));
    }

    /** 표가 맞으면 그 손님 번호, 아니면(위조 · 만료 · 다른 브라우저 키) null */
    String verifyGuest(String token, UUID guestKey, long now) {
        if (token == null || token.length() > 300) {
            return null;
        }
        int dot = token.indexOf('.');
        if (dot <= 0) {
            return null;
        }
        String body;
        byte[] sig;
        try {
            body = new String(B64D.decode(token.substring(0, dot)), StandardCharsets.UTF_8);
            sig = B64D.decode(token.substring(dot + 1));
        } catch (IllegalArgumentException e) {
            return null;
        }
        if (!MessageDigest.isEqual(sig, hmac("guest:" + body))) {
            return null;
        }
        String[] p = body.split("\\|", -1);
        if (p.length != 3 || !p[0].matches("g[0-9a-z]{1,12}")) {
            return null;
        }
        long exp;
        try {
            exp = Long.parseLong(p[2]);
        } catch (NumberFormatException e) {
            return null;
        }
        if (now > exp) {
            return null;
        }
        if (!p[1].isEmpty() && guestKey != null && !p[1].equals(guestKey.toString())) {
            return null;
        }
        return p[0];
    }

    private byte[] hmac(String text) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return mac.doFinal(text.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException | InvalidKeyException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String base36(byte[] b, int len) {
        String s = new java.math.BigInteger(1, java.util.Arrays.copyOf(b, 8)).toString(36);
        while (s.length() < len) {
            s = "0" + s;
        }
        return s.substring(0, len);
    }
}
