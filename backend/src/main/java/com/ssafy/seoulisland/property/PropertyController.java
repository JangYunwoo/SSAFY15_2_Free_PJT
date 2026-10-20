package com.ssafy.seoulisland.property;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * MVP 5 집·부동산 API (docs/mvp.md "MVP 5: 집·부동산").
 *
 * <pre>
 * GET  /api/v1/properties                          분양 목록 (AVAILABLE · SOLD · MINE)
 * POST /api/v1/property-parcels/{parcelId}/purchase  Idempotency-Key, 본문 없음 → 201
 * POST /api/v1/furniture/{itemId}/purchase         Idempotency-Key, 본문 없음 → 201
 * GET  /api/v1/me/properties                       내 집
 * GET  /api/v1/me/space-presence                   들어가 있는 공간 → 200 | 204
 * POST /api/v1/spaces/{spaceId}/enter              { returnPosition: {x,z,ry} }
 * POST /api/v1/spaces/{spaceId}/exit               → { returnPosition }
 * GET  /api/v1/spaces/{spaceId}/placements
 * PUT  /api/v1/spaces/{spaceId}/placements         { layoutVersion, items: [{itemId,x,z,rot}] }
 * </pre>
 *
 * 구매 요청은 가격·소유자를 받지 않는다. 본문이 오면 400 이다.
 */
@RestController
@RequestMapping("/api/v1")
public class PropertyController {
    private final PropertyService properties;
    public PropertyController(PropertyService properties) { this.properties = properties; }
    private UUID account(Authentication auth) { return ((com.ssafy.seoulisland.identity.auth.PlayerPrincipal) auth.getPrincipal()).accountId(); }

    record Enter(@NotNull Map<String, Object> returnPosition) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    record Item(@NotNull String itemId, @NotNull Double x, @NotNull Double z, @NotNull Integer rot) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    record Layout(@NotNull Long layoutVersion, @NotNull @Size(max = PropertyService.MAX_PLACEMENTS, message = "가구는 40개까지 놓을 수 있어요") List<@Valid @NotNull Item> items) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }

    @GetMapping("/properties") Object parcels(Authentication auth) { return properties.parcels(account(auth)); }
    @GetMapping("/me/properties") Object mine(Authentication auth) { return properties.mine(account(auth)); }

    @PostMapping("/property-parcels/{parcelId}/purchase")
    ResponseEntity<?> purchase(Authentication auth, @PathVariable UUID parcelId, @RequestHeader("Idempotency-Key") String key,
            @RequestBody(required = false) String body) {
        if (body != null && !body.isBlank()) throw new ApiProblem(400, "INVALID_REQUEST", "구매 요청에는 본문을 보내지 않습니다. 가격은 서버가 정합니다.");
        var r = properties.purchase(account(auth), parcelId, key);
        return ResponseEntity.status(r.status()).body(r.body());
    }

    @PostMapping("/furniture/{itemId}/purchase")
    ResponseEntity<?> purchaseFurniture(Authentication auth, @PathVariable String itemId, @RequestHeader("Idempotency-Key") String key,
            @RequestBody(required = false) String body) {
        if (body != null && !body.isBlank()) throw new ApiProblem(400, "INVALID_REQUEST", "구매 요청에는 본문을 보내지 않습니다. 가격은 서버가 정합니다.");
        var result = properties.purchaseFurniture(account(auth), itemId, key);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @GetMapping("/me/space-presence")
    ResponseEntity<?> presence(Authentication auth) {
        var p = properties.presence(account(auth));
        return p == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(p);
    }

    @PostMapping("/spaces/{spaceId}/enter")
    Object enter(Authentication auth, @PathVariable UUID spaceId, @Valid @RequestBody Enter body) {
        return properties.enter(account(auth), spaceId, PropertyService.position(body.returnPosition()));
    }

    @PostMapping("/spaces/{spaceId}/exit")
    Object exit(Authentication auth, @PathVariable UUID spaceId, @RequestBody(required = false) String body) {
        if (body != null && !body.isBlank()) throw new ApiProblem(400, "INVALID_REQUEST", "나가기 요청에는 본문을 보내지 않습니다.");
        return properties.exit(account(auth), spaceId);
    }

    @GetMapping("/spaces/{spaceId}/placements")
    Object placements(Authentication auth, @PathVariable UUID spaceId) { return properties.placements(account(auth), spaceId); }

    @PutMapping("/spaces/{spaceId}/placements")
    Object save(Authentication auth, @PathVariable UUID spaceId, @Valid @RequestBody Layout body) {
        var items = body.items().stream().map(i -> new PropertyService.Placement(i.itemId(), i.x(), i.z(), i.rot())).toList();
        return properties.saveLayout(account(auth), spaceId, body.layoutVersion(), items);
    }
}
