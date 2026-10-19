package com.ssafy.seoulisland.storage;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * S3 호환 Object Storage 설정 (app.storage.*). 로컬은 docker compose 의 MinIO.
 *
 * <p>{@code endpoint} 는 서버가 직접 호출하는 주소, {@code publicEndpoint} 는 브라우저가
 * presigned URL 로 접근하는 주소다. 도커 안에서는 둘이 다르다(minio:9000 vs localhost:9000).
 * SigV4 서명에는 Host 가 포함되므로 presign 은 반드시 {@code publicEndpoint} 로 서명한다.
 */
@ConfigurationProperties(prefix = "app.storage")
public record StorageProperties(
        String endpoint,
        String publicEndpoint,
        String region,
        String bucket,
        String accessKey,
        String secretKey,
        boolean pathStyleAccess,
        String sourcePrefix,
        String resultPrefix,
        String thumbnailPrefix,
        Duration uploadUrlTtl,
        Duration previewUrlTtl) {

    private static final Duration DEFAULT_UPLOAD_URL_TTL = Duration.ofMinutes(15);
    private static final Duration DEFAULT_PREVIEW_URL_TTL = Duration.ofMinutes(5);

    public StorageProperties {
        endpoint = blankToNull(endpoint);
        publicEndpoint = blankToNull(publicEndpoint);
        region = orDefault(region, "us-east-1");
        bucket = orDefault(bucket, "seoulisland");
        accessKey = accessKey == null ? "" : accessKey.trim();
        secretKey = secretKey == null ? "" : secretKey.trim();
        sourcePrefix = normalizePrefix(sourcePrefix, "uploads/source");
        resultPrefix = normalizePrefix(resultPrefix, "uploads/result");
        thumbnailPrefix = normalizePrefix(thumbnailPrefix, "uploads/thumbnail");
        uploadUrlTtl = positiveOrDefault(uploadUrlTtl, DEFAULT_UPLOAD_URL_TTL);
        previewUrlTtl = positiveOrDefault(previewUrlTtl, DEFAULT_PREVIEW_URL_TTL);
    }

    /** presign 과 공개 URL 에 쓰는 주소. 따로 지정하지 않으면 내부 endpoint 와 같다. */
    public String effectivePublicEndpoint() {
        return publicEndpoint != null ? publicEndpoint : endpoint;
    }

    /** 자격 증명이 비어 있으면(로컬 기본값) 익명 접근으로 떨어뜨린다. */
    public boolean hasStaticCredentials() {
        return !accessKey.isEmpty() && !secretKey.isEmpty();
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static String orDefault(String value, String fallback) {
        String trimmed = blankToNull(value);
        return trimmed != null ? trimmed : fallback;
    }

    /** 앞뒤 '/' 를 떼어 키 조립이 항상 {@code prefix + "/" + ...} 한 가지 모양이 되게 한다. */
    private static String normalizePrefix(String value, String fallback) {
        String trimmed = orDefault(value, fallback);
        int begin = 0;
        int end = trimmed.length();
        while (begin < end && trimmed.charAt(begin) == '/') {
            begin++;
        }
        while (end > begin && trimmed.charAt(end - 1) == '/') {
            end--;
        }
        String stripped = trimmed.substring(begin, end);
        return stripped.isEmpty() ? fallback : stripped;
    }

    private static Duration positiveOrDefault(Duration value, Duration fallback) {
        return value == null || value.isZero() || value.isNegative() ? fallback : value;
    }

    /** access-key · secret-key 는 절대 찍지 않는다. */
    @Override
    public String toString() {
        return "StorageProperties[endpoint=" + endpoint
                + ", publicEndpoint=" + publicEndpoint
                + ", region=" + region
                + ", bucket=" + bucket
                + ", accessKey=****, secretKey=****"
                + ", pathStyleAccess=" + pathStyleAccess
                + ", sourcePrefix=" + sourcePrefix
                + ", resultPrefix=" + resultPrefix
                + ", thumbnailPrefix=" + thumbnailPrefix
                + ", uploadUrlTtl=" + uploadUrlTtl
                + ", previewUrlTtl=" + previewUrlTtl + ']';
    }
}
