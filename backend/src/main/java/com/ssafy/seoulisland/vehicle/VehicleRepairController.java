package com.ssafy.seoulisland.vehicle;

import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 정비소 (13번 5장 · 10장 #9).
 * <ul>
 *   <li>{@code GET /api/v1/me/vehicles/durability} — 내 차 내구도 · 수리비 · 이번 주 남은 상한</li>
 *   <li>{@code POST /api/v1/me/vehicles/{id}/repair} — Idempotency-Key 필수. 본문은 읽지 않는다 (금액 · 내구도는 서버가 정함)</li>
 * </ul>
 */
@RestController
public class VehicleRepairController {
    private final VehicleWear wear;

    public VehicleRepairController(VehicleWear wear) { this.wear = wear; }

    @GetMapping("/api/v1/me/vehicles/durability")
    Map<String, Object> garage(@CurrentPlayer PlayerPrincipal me) { return wear.garage(me.playerId()); }

    @PostMapping("/api/v1/me/vehicles/{vehicleAssetId}/repair")
    ResponseEntity<?> repair(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID vehicleAssetId,
            @RequestHeader(value = "Idempotency-Key", required = false) String key) {
        var result = wear.repair(me.playerId(), vehicleAssetId, key);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    /** 409 · 422 · 404 · 400 을 500 으로 새지 않게 (vehicle 패키지는 MvpExceptionHandler 범위 밖) — 같은 오류 봉투 */
    @ExceptionHandler(ApiProblem.class)
    ResponseEntity<?> problem(ApiProblem e) {
        return ResponseEntity.status(e.status()).body(Map.of("code", e.code(), "message", e.getMessage(),
                "requestId", UUID.randomUUID().toString(), "details", e.details()));
    }
}
