package com.ssafy.seoulisland.roadrace;

import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import com.ssafy.seoulisland.global.request.RequestId;
import com.ssafy.seoulisland.kart.KartRaceDtos.ErrorBody;
import com.ssafy.seoulisland.kart.KartRaceException;
import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;

/**
 * 도로 레이스 API 오류 본문 (카트 레이스와 같은 형식) {@code {code, message, requestId, fieldErrors?, retryable?}}.
 *
 * <p>여기서 다루지 않는 예외(인증 AUTH_REQUIRED 등)는 다음 순서의
 * {@link com.ssafy.seoulisland.global.error.ApiV1ExceptionHandler} 가 공통 v1 형식으로 처리한다.
 */
@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(basePackageClasses = RoadRaceController.class)
public class RoadRaceExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(RoadRaceExceptionHandler.class);
    public static final String RACE_SAVE_UNAVAILABLE = "RACE_SAVE_UNAVAILABLE";

    @ExceptionHandler(KartRaceException.class)
    ResponseEntity<ErrorBody> business(KartRaceException e) {
        return ResponseEntity.status(e.status())
                .body(new ErrorBody(e.code(), e.getMessage(), RequestId.current(), e.fieldErrors(), null));
    }

    /** 본문을 못 읽은 경우도 이 API 에서는 결과 형식 오류로 본다. */
    @ExceptionHandler({HttpMessageNotReadableException.class, HttpMediaTypeNotSupportedException.class})
    ResponseEntity<ErrorBody> unreadable(Exception e) {
        return business(KartRaceException.invalid(List.of(new FieldError("body", "JSON 형식이 올바르지 않습니다."))));
    }

    /**
     * 잠금 대기 초과 · 쿼리 시간 초과 · 커넥션 못 얻음 같은 일시 장애. 같은 키로 다시 보내면 된다.
     * 경합 수렴 뒤에도 남은 유일 제약 위반도 재시도로 수렴하므로 여기로 보낸다 (500 을 내지 않는다).
     */
    @ExceptionHandler({TransientDataAccessException.class, CannotCreateTransactionException.class,
            DataAccessResourceFailureException.class, DataIntegrityViolationException.class})
    ResponseEntity<ErrorBody> unavailable(Exception e) {
        log.warn("도로 레이스 저장 일시 실패 requestId={}", RequestId.current(), e);
        return ResponseEntity.status(503).header("Retry-After", "1")
                .body(new ErrorBody(RACE_SAVE_UNAVAILABLE, "레이스 기록을 지금 저장하지 못했습니다. 잠시 뒤 같은 요청을 다시 보내 주세요.",
                        RequestId.current(), null, true));
    }
}
