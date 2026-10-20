package com.ssafy.seoulisland.generation.worker;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;

/**
 * 작업 임대(lease) 토큰.
 *
 * <p>claim 응답에 평문을 <b>한 번만</b> 실어 보내고 DB 에는 SHA-256 해시만 남긴다
 * (docs/mvp.md:794, `generation_jobs.lease_token_hash`). DB 가 통째로 새도 남의 작업을
 * 이어받아 complete 를 쏠 수 없다.
 *
 * <p>worker id 만으로는 부족하다. worker id 는 설정에 적힌 고정값이라, lease 가 만료돼
 * 다른 worker 에게 넘어간 뒤에도 옛 worker 가 결과를 덮어쓸 수 있기 때문이다.
 * 토큰은 claim 마다 새로 발급되므로 "지금 이 작업을 들고 있는 그 실행"만 통과한다.
 */
public final class LeaseTokens {

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final int TOKEN_BYTES = 32;

    private LeaseTokens() {
    }

    /** 평문 토큰. 발급 직후 응답에 실리고 서버는 보관하지 않는다. */
    public static String issue() {
        byte[] bytes = new byte[TOKEN_BYTES];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    /** DB 에 저장할 해시. {@code ck_generation_job_lease_hash} 가 소문자 hex 64자리를 요구한다. */
    public static String hash(String token) {
        if (token == null || token.isBlank()) {
            throw new IllegalArgumentException("lease token 이 비어 있습니다");
        }
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 을 쓸 수 없습니다", e);
        }
    }
}
