package com.ssafy.seoulisland.drawnvehicle;

import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 그린 탈것 저장 API (모두 로그인 필요 · 남의 것 404).
 * <ul>
 *   <li>{@code POST /api/v1/me/drawn-vehicles} — Idempotency-Key 필수, 201</li>
 *   <li>{@code GET /api/v1/me/drawn-vehicles} — 목록 (가벼운 요약)</li>
 *   <li>{@code GET /api/v1/me/drawn-vehicles/active} — 소환 중인 것 (없으면 204)</li>
 *   <li>{@code DELETE /api/v1/me/drawn-vehicles/active} — 소환 선택 해제 (서버 차를 고를 때)</li>
 *   <li>{@code GET /api/v1/me/drawn-vehicles/{id}} — 메시 · 꾸미기 · 성능 · 원본 그림 주소(짧게 사는 서명 URL)</li>
 *   <li>{@code PUT /api/v1/me/drawn-vehicles/{id}} — 이름 · 꾸미기 · 성능 고치기 (revision 필수)</li>
 *   <li>{@code PUT /api/v1/me/drawn-vehicles/{id}/active} — 소환해 탈 것으로 고르기</li>
 *   <li>{@code DELETE /api/v1/me/drawn-vehicles/{id}} — 지우기, 204</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/v1/me/drawn-vehicles")
public class DrawnVehicleController {
    private final DrawnVehicleService service;

    public DrawnVehicleController(DrawnVehicleService service) { this.service = service; }

    private static UUID account(Authentication auth) { return ((PlayerPrincipal) auth.getPrincipal()).accountId(); }

    @PostMapping
    ResponseEntity<?> create(Authentication auth, @RequestHeader("Idempotency-Key") String key, @RequestBody DrawnVehicleService.Body body) {
        var result = service.create(account(auth), key, body);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @GetMapping
    Map<String, Object> list(Authentication auth) { return service.list(account(auth)); }

    @GetMapping("/active")
    ResponseEntity<?> active(Authentication auth) {
        return service.active(account(auth)).<ResponseEntity<?>>map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }

    @DeleteMapping("/active")
    ResponseEntity<Void> clearActive(Authentication auth) {
        service.clearSelection(account(auth));
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}")
    Map<String, Object> get(Authentication auth, @PathVariable UUID id) { return service.get(account(auth), id); }

    @PutMapping("/{id}")
    Map<String, Object> update(Authentication auth, @PathVariable UUID id, @RequestBody DrawnVehicleService.Body body) {
        return service.update(account(auth), id, body);
    }

    @PutMapping("/{id}/active")
    Map<String, Object> select(Authentication auth, @PathVariable UUID id) { return service.select(account(auth), id); }

    @DeleteMapping("/{id}")
    ResponseEntity<Void> delete(Authentication auth, @PathVariable UUID id) {
        service.delete(account(auth), id);
        return ResponseEntity.noContent().build();
    }
}
