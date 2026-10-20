package com.ssafy.seoulisland.global.error;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * {@code /api/v1} · {@code /internal/v1} 전용 예외.
 *
 * <p>{@link ErrorCode}가 HTTP 상태와 기본 메시지를 결정한다. {@code details}에는
 * 화면이 다시 계산하지 않아도 되는 보조 값만 담고, storage key 처럼 외부에 드러내면
 * 안 되는 값은 넣지 않는다.
 */
public class ApiV1Exception extends RuntimeException {

    private final ErrorCode code;
    private final transient Map<String, Object> details;

    public ApiV1Exception(ErrorCode code, String message, Map<String, Object> details) {
        super(message == null ? code.defaultMessage() : message);
        this.code = code;
        this.details = details == null ? Map.of() : Map.copyOf(details);
    }

    public ErrorCode code() {
        return code;
    }

    public Map<String, Object> details() {
        return details;
    }

    public static ApiV1Exception of(ErrorCode code) {
        return new ApiV1Exception(code, null, null);
    }

    public static ApiV1Exception of(ErrorCode code, String message) {
        return new ApiV1Exception(code, message, null);
    }

    /** 키·값 쌍을 번갈아 받는다. 예: {@code detailed(INSUFFICIENT_COIN, "...", "price", 500, "balance", 120)} */
    public static ApiV1Exception detailed(ErrorCode code, String message, Object... keyValues) {
        if (keyValues.length % 2 != 0) {
            throw new IllegalArgumentException("details 는 키·값 쌍이어야 합니다.");
        }
        Map<String, Object> map = new LinkedHashMap<>();
        for (int i = 0; i < keyValues.length; i += 2) {
            map.put(String.valueOf(keyValues[i]), keyValues[i + 1]);
        }
        return new ApiV1Exception(code, message, map);
    }

    /** 타인 리소스는 존재 사실도 숨긴다 (docs/erd-api-design.md:666). */
    public static ApiV1Exception notFound() {
        return of(ErrorCode.RESOURCE_NOT_FOUND);
    }
}
