package com.ssafy.seoulisland.global.error;

import java.util.LinkedHashMap;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import com.ssafy.seoulisland.global.request.RequestId;
import com.ssafy.seoulisland.storage.ObjectStorageUnavailableException;

import jakarta.validation.ConstraintViolationException;

/**
 * {@code /api/v1} · {@code /internal/v1} 오류를 {@link ApiV1ErrorResponse} 형식으로 바꾼다.
 *
 * <p>레거시 {@code /api} 는 {@link GlobalExceptionHandler}가 먼저 처리한다. 그쪽 advice 는
 * 레거시 패키지로 범위가 제한되어 있고, 이 advice 는 그 외 전부를 받는다.
 */
@RestControllerAdvice
@Order(Ordered.LOWEST_PRECEDENCE)
public class ApiV1ExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(ApiV1ExceptionHandler.class);

    @ExceptionHandler(ApiV1Exception.class)
    public ResponseEntity<ApiV1ErrorResponse> handleApiV1(ApiV1Exception e) {
        ResponseEntity<ApiV1ErrorResponse> response = respond(e.code(), e.getMessage(), e.details());
        // 다시 올 때를 아는 거절(대기열 가득 참 등)은 표준 헤더로도 알린다. 클라이언트·프록시가 본문을 몰라도 된다.
        Object retryAfter = e.details().get("retryAfterSeconds");
        if (retryAfter instanceof Number seconds) {
            return ResponseEntity.status(response.getStatusCode())
                    .header("Retry-After", Long.toString(seconds.longValue()))
                    .body(response.getBody());
        }
        return response;
    }

    @ExceptionHandler(AuthenticationException.class)
    public ResponseEntity<ApiV1ErrorResponse> handleAuthentication(AuthenticationException e) {
        return respond(ErrorCode.AUTH_REQUIRED, null, null);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ApiV1ErrorResponse> handleAccessDenied(AccessDeniedException e) {
        return respond(ErrorCode.NOT_OWNER, null, null);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiV1ErrorResponse> handleValidation(MethodArgumentNotValidException e) {
        Map<String, Object> fields = new LinkedHashMap<>();
        e.getBindingResult().getFieldErrors()
                .forEach(error -> fields.putIfAbsent(error.getField(), error.getDefaultMessage()));
        String message = e.getBindingResult().getFieldErrors().stream()
                .findFirst()
                .map(error -> error.getDefaultMessage())
                .orElse(ErrorCode.INVALID_REQUEST.defaultMessage());
        return respond(ErrorCode.INVALID_REQUEST, message, fields.isEmpty() ? null : Map.of("fields", fields));
    }

    @ExceptionHandler(ConstraintViolationException.class)
    public ResponseEntity<ApiV1ErrorResponse> handleConstraint(ConstraintViolationException e) {
        return respond(ErrorCode.INVALID_REQUEST, e.getMessage(), null);
    }

    @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class})
    public ResponseEntity<ApiV1ErrorResponse> handleUnreadable(Exception e) {
        return respond(ErrorCode.INVALID_REQUEST, "요청 형식이 올바르지 않습니다.", null);
    }

    @ExceptionHandler(MissingRequestHeaderException.class)
    public ResponseEntity<ApiV1ErrorResponse> handleMissingHeader(MissingRequestHeaderException e) {
        return respond(ErrorCode.INVALID_REQUEST, e.getHeaderName() + " 헤더가 필요합니다.", null);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ApiV1ErrorResponse> handleNoResource(NoResourceFoundException e) {
        return respond(ErrorCode.RESOURCE_NOT_FOUND, null, null);
    }

    @ExceptionHandler(org.springframework.web.HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ApiV1ErrorResponse> handleMethod(org.springframework.web.HttpRequestMethodNotSupportedException e) {
        return respond(ErrorCode.METHOD_NOT_ALLOWED, null, null);
    }

    /**
     * 오브젝트 스토리지가 지금 없을 때.
     *
     * <p>500 으로 묶지 않는다. 클라이언트가 할 일이 다르기 때문이다 — 500 은 재시도해도
     * 소용없다는 뜻이고, 503 은 잠시 뒤에 다시 하면 된다는 뜻이다.
     * 스택은 서버 로그에만 남기고 사용자에게는 보내지 않는다.
     */
    @ExceptionHandler(ObjectStorageUnavailableException.class)
    public ResponseEntity<ApiV1ErrorResponse> handleStorageDown(ObjectStorageUnavailableException e) {
        log.error("오브젝트 스토리지에 닿지 못했습니다 requestId={}", RequestId.current(), e);
        return respond(ErrorCode.STORAGE_UNAVAILABLE, null, Map.of("retryable", true));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiV1ErrorResponse> handleEtc(Exception e) {
        // 내부 예외 메시지는 외부로 내보내지 않는다. 추적은 requestId 로 한다.
        log.error("처리하지 못한 예외 requestId={}", RequestId.current(), e);
        return respond(ErrorCode.INTERNAL_ERROR, null, null);
    }

    private ResponseEntity<ApiV1ErrorResponse> respond(ErrorCode code, String message, Map<String, Object> details) {
        return ResponseEntity.status(code.status())
                .body(ApiV1ErrorResponse.of(code, message, RequestId.current(), details));
    }
}
