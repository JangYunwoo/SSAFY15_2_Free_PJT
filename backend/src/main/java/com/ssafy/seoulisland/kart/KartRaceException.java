package com.ssafy.seoulisland.kart;

import java.util.List;

import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;

/** 카트 레이스 API 의 업무 오류. {@link KartRaceExceptionHandler} 가 본문으로 바꾼다. */
public class KartRaceException extends RuntimeException {

    public static final String INVALID_RACE_RESULT = "INVALID_RACE_RESULT";
    public static final String IDEMPOTENCY_CONFLICT = "IDEMPOTENCY_CONFLICT";
    public static final String INVALID_IDEMPOTENCY_KEY = "INVALID_IDEMPOTENCY_KEY";
    public static final String RACE_NOT_STARTED = "RACE_NOT_STARTED";
    public static final String RACE_TOO_FAST = "RACE_TOO_FAST";
    public static final String RACE_EXPIRED = "RACE_EXPIRED";
    public static final String RACE_TOO_SLOW = "RACE_TOO_SLOW";
    public static final String KART_RETIRED = "KART_RETIRED";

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

    /** 서버가 출발을 기록하지 않은 판 (남의 판 · 다른 트랙/모드 · 이미 쓴 티켓 포함) */
    public static KartRaceException notStarted() {
        return new KartRaceException(409, RACE_NOT_STARTED, "출발 기록이 없는 경기라 결과를 저장할 수 없어요.", null);
    }

    /** 출발 뒤 지난 서버 시간보다 완주 시간이 길다 = 실제로 달리지 않은 결과 */
    public static KartRaceException tooFast() {
        return new KartRaceException(409, RACE_TOO_FAST, "경기 시간이 맞지 않아 결과를 저장할 수 없어요.", null);
    }

    /** 완주 시간이 출발 뒤 지난 서버 시간보다 한참 짧다 = 이 판에서 달린 시간이 아님 (늦게 낸 · 다른 판 결과) */
    public static KartRaceException tooSlow() {
        return new KartRaceException(409, RACE_TOO_SLOW, "경기 시간이 맞지 않아 결과를 저장할 수 없어요.", null);
    }

    public static KartRaceException expired() {
        return new KartRaceException(409, RACE_EXPIRED, "출발한 지 너무 오래된 경기예요. 다시 달려 주세요.", null);
    }

    /** 옛 카트 미니게임은 레이싱 센터로 바뀌었다 — 새 기록은 받지 않는다 (지난 기록 · 랭킹 조회는 그대로). */
    public static KartRaceException retired() {
        return new KartRaceException(410, KART_RETIRED, "카트 레이스는 레이싱 센터로 옮겼어요.", null);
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
