package com.ssafy.seoulisland.generation.upload;

import java.net.URI;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import com.ssafy.seoulisland.generation.ScanStatus;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

/**
 * 업로드 API 요청·응답.
 *
 * <p>응답에 {@code storageKey} 는 절대 넣지 않는다. 클라이언트는 {@code fileId} 와
 * 짧게 사는 presigned URL 만 본다 (docs/api/mvp4-marketplace-api.md:98 과 같은 원칙).
 * 업로더(소유자)도 받지 않는다. 행위자는 세션에서만 나온다.
 */
public final class UploadDtos {

    private UploadDtos() {
    }

    /**
     * presign 요청. 여기서 선언한 값이 presigned URL 서명에 묶이고,
     * finalize 가 스토리지의 실제 값과 다시 대조한다.
     *
     * @param mimeType   PNG · JPEG · WebP 만 허용
     * @param sizeBytes  올릴 바이트 수. 상한은 {@code app.generation.max-image-bytes}
     * @param checksum   올릴 내용의 SHA-256 (소문자 hex 64자리)
     */
    public record PresignRequest(
            @NotBlank(message = "mimeType 을 입력해 주세요.")
            String mimeType,

            @Min(value = 1, message = "sizeBytes 는 1 이상이어야 합니다.")
            @Max(value = Integer.MAX_VALUE, message = "sizeBytes 가 너무 큽니다.")
            long sizeBytes,

            @NotBlank(message = "checksum 을 입력해 주세요.")
            @Pattern(regexp = "^[0-9a-f]{64}$", message = "checksum 은 SHA-256 소문자 hex 64자리여야 합니다.")
            String checksum) {
    }

    /**
     * @param uploadExpiresAt    presigned URL 이 만료되는 시각 (이후에는 다시 presign)
     * @param retentionExpiresAt 저장하지 않으면 파일이 삭제되는 시각 (7일)
     */
    public record PresignResponse(
            UUID fileId,
            URI uploadUrl,
            String method,
            Map<String, String> requiredHeaders,
            Instant uploadExpiresAt,
            Instant retentionExpiresAt) {
    }

    /**
     * finalize 결과.
     *
     * @param rejectReason {@code scanStatus} 가 REJECTED 일 때만 채워진다
     */
    public record FinalizeResponse(
            UUID fileId,
            ScanStatus scanStatus,
            String mimeType,
            Long sizeBytes,
            Integer widthPx,
            Integer heightPx,
            Instant expiresAt,
            String rejectReason) {
    }
}
