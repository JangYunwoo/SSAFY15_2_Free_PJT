package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/**
 * 관리자 쓰기 사유 공통 검사 (9번 2-b, 기본안 D3). 앞뒤 공백을 지운 뒤 2~500자.
 * 아니면 400 {@code INVALID_REQUEST} (details {@code {field: "reason"}}).
 */
public final class AdminReason {

    public static final int MIN = 2;
    public static final int MAX = 500;

    private AdminReason() {
    }

    /** 꼭 받아야 하는 사유. 다듬은 값을 돌려준다. */
    public static String require(String raw) {
        String reason = raw == null ? "" : raw.strip();
        if (reason.length() < MIN || reason.length() > MAX) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST,
                    "사유를 " + MIN + "~" + MAX + "자로 적어 주세요.", "field", "reason");
        }
        return reason;
    }

    /** 비워도 되는 사유 (기본안 D4: QA 보드 일상 작업 · 열람 기록). 비면 기본 문구, 적었으면 같은 규칙으로 검사. */
    public static String optional(String raw, String fallback) {
        return raw == null || raw.isBlank() ? fallback : require(raw);
    }
}
