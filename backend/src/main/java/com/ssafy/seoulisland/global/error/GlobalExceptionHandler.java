package com.ssafy.seoulisland.global.error;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * {@code /api/v1} 밖에 남은 {@code /api/island}(섬 인원 수) 전용 오류 처리. 형식은 {@code {status, message}} 그대로 둔다.
 *
 * <p>{@code /api/v1} 과 {@code /internal/v1} 은 {@link ApiV1ExceptionHandler} 가
 * {@code {code, message, requestId, details}} 형식으로 처리한다. 두 형식이 섞이지 않도록
 * 이 advice 는 island 패키지로만 범위를 제한한다. (옛 손님 데모 API 의 player · shop · record 컨트롤러는 지웠다)
 */
@RestControllerAdvice(basePackages = "com.ssafy.seoulisland.island")
@Order(Ordered.HIGHEST_PRECEDENCE)
public class GlobalExceptionHandler {

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ErrorResponse> handleApi(ApiException e) {
        return ResponseEntity.status(e.getStatus()).body(new ErrorResponse(e.getStatus().value(), e.getMessage()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleValidation(MethodArgumentNotValidException e) {
        String message = e.getBindingResult().getFieldErrors().stream()
                .findFirst()
                .map(err -> err.getDefaultMessage())
                .orElse("요청 값이 올바르지 않아요");
        return ResponseEntity.badRequest().body(new ErrorResponse(400, message));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ErrorResponse> handleUnreadable(HttpMessageNotReadableException e) {
        return ResponseEntity.badRequest().body(new ErrorResponse(400, "요청 형식이 올바르지 않아요"));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleEtc(Exception e) {
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(new ErrorResponse(500, "서버에서 문제가 생겼어요"));
    }
}
