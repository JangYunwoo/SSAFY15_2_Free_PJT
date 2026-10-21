package com.ssafy.seoulisland.vehiclemodel;

import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 차종 · 등급 성능 상점.
 * <ul>
 *   <li>{@code GET /api/v1/vehicle-models} — 손님도 조회 (보유 여부는 회원만)</li>
 *   <li>{@code POST /api/v1/me/vehicle-models/{code}/purchase} — Idempotency-Key 필수</li>
 *   <li>{@code PUT /api/v1/me/vehicles/{id}/model} — 내 저장 차에 성능 모델 적용 (겉모습 그대로)</li>
 * </ul>
 */
@RestController
public class VehicleModelController {
    private final VehicleModelService models;

    public VehicleModelController(VehicleModelService models) { this.models = models; }

    private static UUID account(Authentication auth) {
        return auth != null && auth.getPrincipal() instanceof PlayerPrincipal p ? p.accountId() : null;
    }

    @GetMapping("/api/v1/vehicle-models")
    Map<String, Object> catalog(Authentication auth) { return models.catalog(account(auth)); }

    @PostMapping("/api/v1/me/vehicle-models/{code}/purchase")
    ResponseEntity<?> purchase(Authentication auth, @PathVariable String code, @RequestHeader("Idempotency-Key") String key) {
        var result = models.purchase(account(auth), code, key);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    public record ApplyRequest(String modelCode) {}

    @PutMapping("/api/v1/me/vehicles/{vehicleAssetId}/model")
    Map<String, Object> apply(Authentication auth, @PathVariable UUID vehicleAssetId, @RequestBody ApplyRequest body) {
        return models.applyToVehicle(account(auth), vehicleAssetId, body == null ? null : body.modelCode());
    }
}
