package com.ssafy.seoulisland.config;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * worker service identity 설정 (app.worker.*).
 *
 * <p>worker 는 사용자 세션이 아니라 자기 자격 증명으로 인증한다. {@code workerId:secret} 을 쉼표로
 * 여러 개 둘 수 있어 무중단 회전이 가능하다. 값은 환경 변수로만 전달하고 Git 에 두지 않는다(docs/mvp.md:794).
 *
 * <p>secret 은 어떤 경로로도 로그에 남으면 안 된다. {@link #toString()} 은 항상 마스킹한다.
 */
@ConfigurationProperties(prefix = "app.worker")
public class WorkerProperties {

    private final String credentials;
    private final Duration leaseDuration;
    private final Duration heartbeatTimeout;
    private final Map<String, String> parsed;

    public WorkerProperties(String credentials, Duration leaseDuration, Duration heartbeatTimeout) {
        this.credentials = credentials == null ? "" : credentials;
        this.leaseDuration = positiveOrDefault(leaseDuration, Duration.ofMinutes(5));
        this.heartbeatTimeout = positiveOrDefault(heartbeatTimeout, Duration.ofMinutes(2));
        this.parsed = parse(this.credentials);
    }

    /** 원문 {@code workerId:secret,workerId:secret}. 절대 로그로 내보내지 않는다. */
    public String getCredentials() {
        return credentials;
    }

    public Duration getLeaseDuration() {
        return leaseDuration;
    }

    public Duration getHeartbeatTimeout() {
        return heartbeatTimeout;
    }

    /** workerId -> secret (적은 순서 그대로). 빈 항목·형식이 틀린 항목은 버린다. 이 값은 로그에 찍지 않는다. */
    public Map<String, String> parsed() {
        return parsed;
    }

    /** 타이밍 공격을 피하려고 바이트 단위 상수 시간 비교를 쓴다. */
    public boolean matches(String workerId, String secret) {
        if (workerId == null || secret == null) {
            return false;
        }
        String expected = parsed.get(workerId.trim());
        if (expected == null) {
            return false;
        }
        return MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                secret.getBytes(StandardCharsets.UTF_8));
    }

    private static Map<String, String> parse(String raw) {
        Map<String, String> result = new LinkedHashMap<>();
        for (String entry : raw.split(",")) {
            String trimmed = entry.trim();
            if (trimmed.isEmpty()) {
                continue;
            }
            // secret 안에 ':' 가 있을 수 있으므로 첫 번째 구분자만 쓴다.
            int sep = trimmed.indexOf(':');
            if (sep <= 0 || sep == trimmed.length() - 1) {
                continue;
            }
            String workerId = trimmed.substring(0, sep).trim();
            String secret = trimmed.substring(sep + 1).trim();
            if (!workerId.isEmpty() && !secret.isEmpty()) {
                result.put(workerId, secret);
            }
        }
        // 순서를 지킨다: 로컬 Worker 는 첫 번째 항목을 쓴다 (LocalWorkerLauncher)
        return Collections.unmodifiableMap(result);
    }

    private static Duration positiveOrDefault(Duration value, Duration fallback) {
        return value == null || value.isZero() || value.isNegative() ? fallback : value;
    }

    /** credentials 는 마스킹한다. worker 수만 드러낸다. */
    @Override
    public String toString() {
        return "WorkerProperties[credentials=****(" + parsed.size() + " workers)"
                + ", leaseDuration=" + leaseDuration
                + ", heartbeatTimeout=" + heartbeatTimeout + ']';
    }
}
