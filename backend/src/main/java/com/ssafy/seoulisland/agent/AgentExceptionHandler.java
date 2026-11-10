package com.ssafy.seoulisland.agent;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import com.ssafy.seoulisland.mvp.ApiProblem;

/** 에이전트 API 의 {@link ApiProblem} → { code, message } (403 에이전트 아님 · 400 형식 · 404 없음) */
@RestControllerAdvice(basePackageClasses = AgentController.class)
@Order(Ordered.HIGHEST_PRECEDENCE)
final class AgentExceptionHandler {
    @ExceptionHandler(ApiProblem.class)
    ResponseEntity<Map<String, Object>> problem(ApiProblem error) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("code", error.code());
        body.put("message", error.getMessage());
        return ResponseEntity.status(error.status()).body(body);
    }
}
