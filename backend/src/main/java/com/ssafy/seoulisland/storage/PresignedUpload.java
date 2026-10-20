package com.ssafy.seoulisland.storage;

import java.net.URI;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * 클라이언트가 원본 파일을 직접 올릴 때 쓰는 1회용 업로드 티켓.
 *
 * <p>{@code requiredHeaders} 는 서명에 포함된 헤더라 하나라도 빠지거나 값이 다르면 스토리지가 거절한다.
 * 즉 발급 때 정한 Content-Type · Content-Length 와 다른 파일은 올릴 수 없다.
 *
 * @param fileId          uploaded_files 행 식별자 (업로드 완료 보고 때 돌려받는 값)
 * @param url             presigned URL
 * @param method          이 URL 로 보내야 하는 HTTP 메서드 (PUT)
 * @param requiredHeaders 클라이언트가 그대로 실어야 하는 헤더
 * @param expiresAt       URL 만료 시각
 */
public record PresignedUpload(
        UUID fileId,
        URI url,
        String method,
        Map<String, String> requiredHeaders,
        Instant expiresAt) {

    public PresignedUpload {
        requiredHeaders = requiredHeaders == null
                ? Map.of()
                : Map.copyOf(new LinkedHashMap<>(requiredHeaders));
        method = method == null || method.isBlank() ? "PUT" : method;
    }
}
