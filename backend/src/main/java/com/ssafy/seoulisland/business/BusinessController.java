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
 * 사업 v2 (BUSINESS_V2_ENABLED, 13번 4-2) — 모두 Idempotency-Key 필수, 금액 · 값 · 평판은 서버가 정한다:
 * POST /api/v1/me/business/equipment          설비 한 단계 올리기 {level?} (올리려는 단계, 지금+1 이 아니면 409)
 * POST /api/v1/me/business/stock              납품 {fishIds:[내 생선 id], crops:[{itemCode, quantity}]} — 돈은 정산 때
 * POST /api/v1/me/business/missions/customer  손님 주문 맞추기 {choice}
 */
@RestController
public class BusinessController {
    public record RegisterRequest(String sector, java.util.UUID siteId) {}

    public record EquipmentRequest(Integer level) {}

    public record StockRequest(java.util.List<java.util.UUID> fishIds, java.util.List<BusinessService.CropLine> crops) {}

    public record CustomerRequest(String choice) {}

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
        var result = business.register(me.playerId(), request == null ? null : request.sector(), request == null ? null : request.siteId(),
                key, Instant.now());
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @PostMapping("/api/v1/me/business/settle")
    public ResponseEntity<?> settle(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key) {
        var result = business.settle(me.playerId(), key, Instant.now());
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @PostMapping("/api/v1/me/business/equipment")
    public ResponseEntity<?> equipment(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key,
            @RequestBody(required = false) EquipmentRequest request) {
        var result = business.upgradeEquipment(me.playerId(), request == null ? null : request.level(), key, Instant.now());
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @PostMapping("/api/v1/me/business/stock")
    public ResponseEntity<?> stock(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key,
            @RequestBody StockRequest request) {
        var result = business.deliver(me.playerId(), request == null ? null : request.fishIds(), request == null ? null : request.crops(),
                key, Instant.now());
        return ResponseEntity.status(result.status()).body(result.body());
    }

    /** 홍보 전단 인쇄 (13번 5장): 본문 없음 · 금액 · 평판은 서버 값 */
    @PostMapping("/api/v1/me/business/flyer")
    public ResponseEntity<?> flyer(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key) {
        var result = business.printFlyer(me.playerId(), key, Instant.now());
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @PostMapping("/api/v1/me/business/missions/customer")
    public ResponseEntity<?> customer(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key,
            @RequestBody CustomerRequest request) {
        var result = business.serveCustomer(me.playerId(), request == null ? null : request.choice(), key, Instant.now());
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
