package com.ssafy.seoulisland.kart;

import java.util.List;

import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;

/** 카트 레이스 API 의 업무 오류. {@link KartRaceExceptionHandler} 가 본문으로 바꾼다. */
public class KartRaceException extends RuntimeException {

    public static final String INVALID_RACE_RESULT = "INVALID_RACE_RESULT";
    public static final String IDEMPOTENCY_CONFLICT = "IDEMPOTENCY_CONFLICT";
    public static final String INVALID_IDEMPOTENCY_KEY = "INVALID_IDEMPOTENCY_KEY";

    private final int status;
    private final String code;
    private final List<FieldError> fieldErrors;

    public KartRaceException(int status, String code, String message, List<FieldError> fieldErrors) {
        super(message);
        this.status = status;
        this.code = code;
        this.fieldErrors = fieldErrors == null ? null : List.copyOf(fieldErrors);
    }

    public static KartRaceException invalid(List<FieldError> fieldErrors) {
        return new KartRaceException(400, INVALID_RACE_RESULT, "레이스 결과가 올바르지 않습니다.", fieldErrors);
    }

    public static KartRaceException conflict() {
        return new KartRaceException(409, IDEMPOTENCY_CONFLICT, "race identity already has a different payload", null);
    }

    public static KartRaceException invalidKey() {
        return new KartRaceException(400, INVALID_IDEMPOTENCY_KEY,
                "Idempotency-Key 헤더가 필요합니다. 영문·숫자 및 _ . : - 1~100자입니다.", null);
    }

    public int status() {
        return status;
    }

    public String code() {
        return code;
    }

    public List<FieldError> fieldErrors() {
        return fieldErrors;
    }
}
