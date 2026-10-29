package com.ssafy.seoulisland.racing.league;

import java.util.List;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import com.ssafy.seoulisland.global.request.RequestId;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.ErrorBody;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.FieldError;

/** 레이싱 리그 기록 API 업무 오류 {@code {code, message, requestId, fieldErrors?}}. */
public class RacingLeagueException extends RuntimeException {

    public static final String INVALID_REQUEST = "INVALID_RACING_REQUEST";
    public static final String MAP_NOT_RECORDABLE = "RACING_MAP_NOT_RECORDABLE";
    public static final String RACE_NOT_STARTED = "RACE_NOT_STARTED";
    public static final String RACE_EXPIRED = "RACE_EXPIRED";
    public static final String RACE_TOO_FAST = "RACE_TOO_FAST";
    public static final String CHECKPOINT_ORDER = "RACE_CHECKPOINT_ORDER";
    public static final String IDEMPOTENCY_CONFLICT = "IDEMPOTENCY_CONFLICT";
    public static final String INVALID_IDEMPOTENCY_KEY = "INVALID_IDEMPOTENCY_KEY";
    public static final String RANKED_TIER = "RACING_RANKED_TIER";
    public static final String ROOM_NOT_FOUND = "RACING_ROOM_NOT_FOUND";
    public static final String ROOM_CONFLICT = "RACING_ROOM_CONFLICT";
    public static final String ROOM_BUSY = "RACING_ROOM_BUSY";
    public static final String VEHICLE_LOCKED = "RACING_VEHICLE_LOCKED";

    private final int status;
    private final String code;
    private final List<FieldError> fieldErrors;

    RacingLeagueException(int status, String code, String message, List<FieldError> fieldErrors) {
        super(message);
        this.status = status;
        this.code = code;
        this.fieldErrors = fieldErrors == null ? null : List.copyOf(fieldErrors);
    }

    static RacingLeagueException invalid(List<FieldError> errors) {
        return new RacingLeagueException(400, INVALID_REQUEST, "레이싱 요청이 올바르지 않습니다.", errors);
    }

    /** 그 티어 목록에 없는 실제 맵 · 시드 풀 밖 랜덤 맵 · 지난 오늘의 서킷 (연습 · 친선은 기록하지 않음) */
    static RacingLeagueException mapNotRecordable() {
        return new RacingLeagueException(400, MAP_NOT_RECORDABLE, "기록하지 않는 맵이에요. (풀 밖 랜덤 맵은 연습 · 친선만)", null);
    }

    static RacingLeagueException notStarted() {
        return new RacingLeagueException(409, RACE_NOT_STARTED, "출발 기록이 없는 경기라 결과를 저장할 수 없어요.", null);
    }

    static RacingLeagueException expired() {
        return new RacingLeagueException(409, RACE_EXPIRED, "출발한 지 너무 오래된 경기예요. 다시 달려 주세요.", null);
    }

    /** 랩 · 구간이 맵 기준보다 너무 빠르거나, 출발 뒤 지난 서버 시간보다 경기 시간이 길다 */
    static RacingLeagueException tooFast(String why) {
        return new RacingLeagueException(409, RACE_TOO_FAST, "경기 시간이 맞지 않아 결과를 저장할 수 없어요.", List.of(new FieldError("splits", why)));
    }

    static RacingLeagueException checkpointOrder(String why) {
        return new RacingLeagueException(409, CHECKPOINT_ORDER, "구간을 지난 순서가 맞지 않아 결과를 저장할 수 없어요.", List.of(new FieldError("splits", why)));
    }

    static RacingLeagueException conflict() {
        return new RacingLeagueException(409, IDEMPOTENCY_CONFLICT, "race identity already has a different payload", null);
    }

    /** 랭크전은 내 랭크 티어로만 (다른 티어는 친선 · 기록전). */
    static RacingLeagueException rankedTier(String tier) {
        return new RacingLeagueException(409, RANKED_TIER, "랭크전은 내 티어(" + tier + ")로만 달릴 수 있어요.", null);
    }

    /** 레이싱 레벨이 모자라 아직 못 타는 클래스 (racing-tiers.json unlockLevel). */
    static RacingLeagueException vehicleLocked(String tier, int need) {
        return new RacingLeagueException(403, VEHICLE_LOCKED, "레이싱 레벨 " + need + "부터 탈 수 있는 차예요.",
                List.of(new FieldError("tier", tier + " 클래스는 레벨 " + need + " 필요")));
    }

    static RacingLeagueException roomNotFound() {
        return new RacingLeagueException(404, ROOM_NOT_FOUND, "방을 찾을 수 없어요.", null);
    }

    /** 방 규칙 위반 (가득 참 · 이미 출발 · 다른 방에 참가 중 · 랭크방 티어 등) */
    static RacingLeagueException room(String message) {
        return new RacingLeagueException(409, ROOM_CONFLICT, message, null);
    }

    static RacingLeagueException roomBusy() {
        return new RacingLeagueException(503, ROOM_BUSY, "방이 많아요. 잠시 뒤 다시 시도해 주세요.", null);
    }

    static RacingLeagueException invalidKey() {
        return new RacingLeagueException(400, INVALID_IDEMPOTENCY_KEY,
                "Idempotency-Key 헤더가 필요합니다. 영문·숫자 및 _ . : - 1~100자입니다.", null);
    }

    public int status() {
        return status;
    }

    public String code() {
        return code;
    }

    @Order(Ordered.HIGHEST_PRECEDENCE)
    @RestControllerAdvice(basePackageClasses = RacingLeagueController.class)
    static class Handler {
        @ExceptionHandler(RacingLeagueException.class)
        ResponseEntity<ErrorBody> business(RacingLeagueException e) {
            return ResponseEntity.status(e.status).body(new ErrorBody(e.code, e.getMessage(), RequestId.current(), e.fieldErrors));
        }

        @ExceptionHandler(HttpMessageNotReadableException.class)
        ResponseEntity<ErrorBody> unreadable(HttpMessageNotReadableException e) {
            return business(invalid(List.of(new FieldError("body", "JSON 형식이 올바르지 않습니다."))));
        }
    }
}
