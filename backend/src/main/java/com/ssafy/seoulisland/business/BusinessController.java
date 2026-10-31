package com.ssafy.seoulisland.business;

import java.time.Instant;
import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * GET  /api/v1/me/business           업종 목록 · 운영 중인 사업 · 이번 구간 미리보기 · 정산 이력 · 4막 요약
 * POST /api/v1/me/business/register  업종 선택 · 사업자 등록 {sector} (Idempotency-Key 필수, 등록비는 서버가 정한다)
 * POST /api/v1/me/business/settle    이번 주 정산 (Idempotency-Key 필수, 금액은 서버가 정한다)
 */
@RestController
public class BusinessController {
    public record RegisterRequest(String sector) {}

    private final BusinessService business;

    public BusinessController(BusinessService business) {
        this.business = business;
    }

    @GetMapping("/api/v1/me/business")
    public Map<String, Object> view(@CurrentPlayer PlayerPrincipal me) {
        return business.view(me.playerId(), Instant.now());
    }

    @PostMapping("/api/v1/me/business/register")
    public ResponseEntity<?> register(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key,
            @RequestBody RegisterRequest request) {
        var result = business.register(me.playerId(), request == null ? null : request.sector(), key, Instant.now());
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @PostMapping("/api/v1/me/business/settle")
    public ResponseEntity<?> settle(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key) {
        var result = business.settle(me.playerId(), key, Instant.now());
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
