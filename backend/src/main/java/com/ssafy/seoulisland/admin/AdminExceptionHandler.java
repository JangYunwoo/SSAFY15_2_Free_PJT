package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.mvp.ApiProblem;
import java.util.Map;
import java.util.UUID;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * 관리자 API 의 업무 오류({@link ApiProblem}: 한도 · 잔액 · 멱등 키)를 공통 오류 봉투로.
 * 권한 오류({@code ApiV1Exception})는 여기서 잡지 않고 전역 처리기로 넘긴다.
 */
@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(basePackages = "com.ssafy.seoulisland.admin")
class AdminExceptionHandler {

    @ExceptionHandler(ApiProblem.class)
    ResponseEntity<?> business(ApiProblem e) {
        return ResponseEntity.status(e.status()).body(Map.of("code", e.code(), "message", e.getMessage(),
                "requestId", UUID.randomUUID().toString(), "details", e.details()));
    }
}
