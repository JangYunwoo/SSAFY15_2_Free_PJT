package com.ssafy.seoulisland.global.error;

import java.util.Map;

/**
 * {@code /api/v1} · {@code /internal/v1} 공통 오류 본문.
 *
 * <p>형식은 {@code docs/erd-api-design.md} §9.3 과 {@code docs/mvp.md:743} 을 따른다.
 *
 * <pre>
 * { "code": "INSUFFICIENT_COIN", "message": "...", "requestId": "0192...", "details": { } }
 * </pre>
 */
public record ApiV1ErrorResponse(String code, String message, String requestId, Map<String, Object> details) {

    public static ApiV1ErrorResponse of(ErrorCode code, String message, String requestId, Map<String, Object> details) {
        return new ApiV1ErrorResponse(
                code.name(),
                message == null ? code.defaultMessage() : message,
                requestId,
                details == null || details.isEmpty() ? Map.of() : details);
    }
}
