package com.ssafy.seoulisland.mvp;

import java.util.Map;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.bind.MissingRequestHeaderException;

@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(basePackages = {"com.ssafy.seoulisland.mvp", "com.ssafy.seoulisland.market", "com.ssafy.seoulisland.property", "com.ssafy.seoulisland.lottery", "com.ssafy.seoulisland.loan", "com.ssafy.seoulisland.social", "com.ssafy.seoulisland.mail", "com.ssafy.seoulisland.coop", "com.ssafy.seoulisland.vehiclemodel", "com.ssafy.seoulisland.drawnvehicle", "com.ssafy.seoulisland.casino", "com.ssafy.seoulisland.farm", "com.ssafy.seoulisland.npc", "com.ssafy.seoulisland.booth", "com.ssafy.seoulisland.notice", "com.ssafy.seoulisland.business", "com.ssafy.seoulisland.fishing"})
public class MvpExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(MvpExceptionHandler.class);

    /** 상태 없는 전역 처리기. v1 오류 봉투를 같은 모양으로 만들려고 빌려 쓴다. */
    private final com.ssafy.seoulisland.global.error.ApiV1ExceptionHandler v1 = new com.ssafy.seoulisland.global.error.ApiV1ExceptionHandler();

    static Map<String, Object> body(String code, String message, Map<String, Object> details) {
        return Map.of("code", code, "message", message, "requestId", UUID.randomUUID().toString(), "details", details);
    }

    @ExceptionHandler(ApiProblem.class)
    ResponseEntity<?> business(ApiProblem e) {
        return ResponseEntity.status(e.status).body(body(e.code, e.getMessage(), e.details));
    }

    /**
     * 관리자 확인({@code AdminGuard.require} · {@code AdminPathInterceptor}) 같은 v1 오류는 v1 형식 그대로.
     * 없으면 아래 {@code Exception} 이 받아 500 이 된다.
     */
    @ExceptionHandler(com.ssafy.seoulisland.global.error.ApiV1Exception.class)
    ResponseEntity<?> v1(com.ssafy.seoulisland.global.error.ApiV1Exception e) {
        return v1.handleApiV1(e);
    }

    @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class,
            MissingRequestHeaderException.class, org.springframework.web.bind.MissingServletRequestParameterException.class,
            org.springframework.web.multipart.support.MissingServletRequestPartException.class})
    ResponseEntity<?> invalid(Exception e) {
        return ResponseEntity.badRequest().body(body("INVALID_REQUEST", "요청 형식과 필수 헤더를 확인해 주세요.", Map.of()));
    }

    @ExceptionHandler(org.springframework.web.multipart.MaxUploadSizeExceededException.class)
    ResponseEntity<?> uploadTooLarge(Exception e) {
        return ResponseEntity.status(413).body(body("ARTIFACT_TOO_LARGE", "GLB 파일은 10MiB 이하여야 합니다.", Map.of()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<?> validation(MethodArgumentNotValidException e) {
        String message = e.getBindingResult().getFieldErrors().getFirst().getDefaultMessage();
        return ResponseEntity.badRequest().body(body("INVALID_REQUEST", message, Map.of()));
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<?> conflict(DataIntegrityViolationException e) {
        return ResponseEntity.status(409).body(body("DATA_CONFLICT", "이미 등록되었거나 처리된 데이터입니다.", Map.of()));
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<?> unexpected(Exception e) {
        var response = body("INTERNAL_ERROR", "서버에서 문제가 발생했습니다.", Map.of());
        log.error("API failure requestId={}", response.get("requestId"), e);
        return ResponseEntity.internalServerError().body(response);
    }
}
