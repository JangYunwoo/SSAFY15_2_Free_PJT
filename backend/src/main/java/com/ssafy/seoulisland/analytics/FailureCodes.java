package com.ssafy.seoulisland.analytics;

import java.util.Locale;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.storage.ObjectStorageUnavailableException;

/**
 * 실패 코드 정리.
 *
 * <p>분석 테이블에는 오류 <b>코드</b>만 남긴다. 오류 메시지는 worker 가 보낸 자유 문장이라
 * 파일 경로·URL·사용자 입력이 섞일 수 있다. 코드도 worker 가 보낸 값이면 믿지 않고
 * {@code [A-Z0-9_]} 만 남겨 60자로 자른다 ({@code ck_analytics_event_failure_code}).
 */
public final class FailureCodes {

    public static final String UNKNOWN = "UNKNOWN";
    public static final String CANCELLED = "CANCELLED";
    public static final String TIMEOUT = "TIMEOUT";

    private static final int MAX = 60;

    private FailureCodes() {
    }

    public static String sanitize(String raw) {
        if (raw == null || raw.isBlank()) {
            return UNKNOWN;
        }
        String upper = raw.trim().toUpperCase(Locale.ROOT);
        StringBuilder out = new StringBuilder(Math.min(upper.length(), MAX));
        for (int i = 0; i < upper.length() && out.length() < MAX; i++) {
            char c = upper.charAt(i);
            boolean allowed = (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_';
            out.append(allowed ? c : '_');
        }
        String code = out.toString();
        return code.chars().allMatch(c -> c == '_') ? UNKNOWN : code;
    }

    /** 사용자 요청이 실패한 이유. 응답으로 나간 오류 코드와 같은 값을 쓴다. */
    public static String of(Throwable error) {
        if (error instanceof ApiV1Exception api) {
            return api.code().name();
        }
        if (error instanceof ObjectStorageUnavailableException) {
            return ErrorCode.STORAGE_UNAVAILABLE.name();
        }
        return ErrorCode.INTERNAL_ERROR.name();
    }
}
