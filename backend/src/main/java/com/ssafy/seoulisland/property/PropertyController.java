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
 * GET  /api/v1/properties                          매물 목록 (등급 · 상태 · 조건 · 판매 견적. 보유 수익은 0 — V20261026012038)
 * GET  /api/v1/properties/{parcelId}               매물 상세 (구매 확인 전 서버 가격 재조회)
 * POST /api/v1/property-parcels/{parcelId}/purchase  Idempotency-Key, 본문 없음 → 201
 * POST /api/v1/furniture/{itemId}/purchase         Idempotency-Key, 본문 없음 → 201
 * GET  /api/v1/me/properties                       내 부동산 (판매 견적 · 차단 사유 = 대출 담보)
 * GET  /api/v1/property-market/summary             지역별 매물 수 · 남은 수 · 최저/최고가 · 최근 7일 거래 수 (읽기 전용 · 캐시 60초 · 파라미터 없음)
 * GET  /api/v1/me/property-transfers               내 부동산 소유권 이력 (분양 · 시스템 매입)
 * POST /api/v1/me/properties/{propertyId}/claim-income  Idempotency-Key, 본문 없음 → 200 (보유 수익이 없어 늘 0 · 옛 화면 호환)
 * POST /api/v1/me/properties/{propertyId}/sell          Idempotency-Key, 본문 없음 → 200
 *                                                  409 PROPERTY_RESALE_COOLDOWN {availableAt} (app.property.resale-cooldown-minutes > 0 일 때만)
 * GET  /api/v1/me/space-presence                   들어가 있는 공간 → 200 | 204
 * POST /api/v1/spaces/{spaceId}/enter              { returnPosition: {x,z,ry} }
 * POST /api/v1/spaces/{spaceId}/exit               → { returnPosition }
 * GET  /api/v1/spaces/{spaceId}/placements
 * PUT  /api/v1/spaces/{spaceId}/placements         { layoutVersion, items: [{itemId,x,z,rot}] }
 * PUT  /api/v1/me/spaces/{spaceId}/wallpaper       Idempotency-Key, { color: '#rrggbb' | null, pattern?: id } → 200 { spaceId, wallpaper, wallpaperPattern, price, coinBalance }
 * PUT  /api/v1/me/spaces/{spaceId}/floor           Idempotency-Key, { color: '#rrggbb' | null, pattern?: id } → 200 { spaceId, floor, floorPattern, price, coinBalance }
 * PUT  /api/v1/me/spaces/{spaceId}/door            Idempotency-Key, { pattern: id | null } → 200 { spaceId, door, price, coinBalance }
 * PUT  /api/v1/me/spaces/{spaceId}/stairs          Idempotency-Key, { pattern: id | null } → 200 { spaceId, stairs, price, coinBalance } (2층집부터 · 409 NO_STAIRS)
 * PUT  /api/v1/me/spaces/{spaceId}/window          Idempotency-Key, { pattern: id | null } → 200 { spaceId, window, price, coinBalance } (방에 있는 창문 모양)
 *                                                  논현 홈데코 벽지 · 바닥 · 문 · 계단 · 창문 (shared/home-decor.json price · patterns) · 지금과 같거나 둘 다 null(기본) 이면 무료
 *                                                  400 INVALID_WALLPAPER | INVALID_FLOOR | INVALID_DOOR | INVALID_STAIRS | INVALID_WINDOW · 404 SPACE_NOT_FOUND · 422 INSUFFICIENT_COIN
 * </pre>
 *
 * 구매 요청은 가격·소유자를 받지 않는다. 본문이 오면 400 이다.
 */
@RestController
@RequestMapping("/api/v1")
public class PropertyController {
    private final PropertyService properties;
    private final PropertyEconomyService economy;
    private final PropertyDevelopment development;
    private final PropertyVisits visits;
    private final HomeDecorService decor;
    private final PropertyMarketSummary market;
    public PropertyController(PropertyService properties, PropertyEconomyService economy, PropertyDevelopment development, PropertyVisits visits, HomeDecorService decor,
            PropertyMarketSummary market) {
        this.properties = properties; this.economy = economy; this.development = development; this.visits = visits; this.decor = decor; this.market = market;
    }
    private UUID account(Authentication auth) { return ((com.ssafy.seoulisland.identity.auth.PlayerPrincipal) auth.getPrincipal()).accountId(); }

    record Enter(@NotNull Map<String, Object> returnPosition) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    /** floor: 2층집의 층 (0 = 1층 · 1 = 2층, 안 보내면 1층) · shelf: 받침 가구의 몇 번째 단 (0 = 윗면 · 1, 2 = 위 선반, 안 보내면 0) */
    record Item(@NotNull String itemId, @NotNull Double x, @NotNull Double z, @NotNull Integer rot, Integer floor, Integer shelf) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    record Layout(@NotNull Long layoutVersion, @NotNull @Size(max = PropertyService.MAX_PLACEMENTS, message = "가구를 너무 많이 놓았어요") List<@Valid @NotNull Item> items) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }

    record Build(@NotNull @Size(max=24) String templateCode) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); }
    }
    record Visit(@NotNull @Size(max=32) String code) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); }
    }
    /** color: '#rrggbb' (소문자) · pattern: home-decor.json 무늬 id · 둘 다 null 이면 기본으로 */
    record Paint(@Size(max = 7) String color, @Size(max = 40) String pattern) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    @GetMapping("/property-building-templates") Object templates() { return Map.of("items",development.templates()); }
    @PostMapping("/me/properties/{propertyId}/build")
    ResponseEntity<?> build(Authentication auth,@PathVariable UUID propertyId,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody Build body) {
        var r=development.build(account(auth),propertyId,body.templateCode(),key);
        return ResponseEntity.status(r.status()).body(r.body());
    }
    @PostMapping("/spaces/{spaceId}/invitations")
    Object invite(Authentication auth,@PathVariable UUID spaceId,@RequestBody(required=false) String body) {
        if (body!=null && !body.isBlank()) throw new ApiProblem(400,"INVALID_REQUEST","초대 발급에는 본문을 보내지 않습니다.");
        return visits.invite(account(auth),spaceId);
    }
    @DeleteMapping("/spaces/{spaceId}/invitations")
    ResponseEntity<?> revoke(Authentication auth,@PathVariable UUID spaceId) { visits.revoke(account(auth),spaceId); return ResponseEntity.noContent().build(); }
    @PostMapping("/property-visits") Object visit(Authentication auth,@Valid @RequestBody Visit body) { return visits.redeem(account(auth),body.code()); }

    @GetMapping("/properties") Object parcels(Authentication auth) { return economy.parcels(account(auth)); }
    @GetMapping("/properties/{parcelId}") Object parcel(Authentication auth, @PathVariable UUID parcelId) { return economy.parcel(account(auth), parcelId); }
    @GetMapping("/properties/{parcelId}/market") Object market(Authentication auth, @PathVariable UUID parcelId) { return economy.market(account(auth), parcelId); }
    @GetMapping("/me/properties") Object mine(Authentication auth) { return economy.mine(account(auth)); }
    @GetMapping("/me/property-transfers") Object transfers(Authentication auth) { return economy.history(account(auth)); }

    @PostMapping("/me/properties/{propertyId}/claim-income")
    ResponseEntity<?> claim(Authentication auth, @PathVariable UUID propertyId, @RequestHeader("Idempotency-Key") String key,
            @RequestBody(required = false) String body) {
        if (body != null && !body.isBlank()) throw new ApiProblem(400, "INVALID_REQUEST", "수익 수령에는 본문을 보내지 않습니다. 금액은 서버가 정합니다.");
        var r = economy.claim(account(auth), propertyId, key);
        return ResponseEntity.status(r.status()).body(r.body());
    }

    /** 지역별 시장 요약. 요청 값은 받지 않는다 (쿼리 파라미터를 보내도 같은 고정 쿼리 · 같은 캐시). */
    @GetMapping("/property-market/summary")
    Map<String, Object> marketSummary() { return market.summary(); }

    @PostMapping("/me/properties/{propertyId}/sell")
    ResponseEntity<?> sell(Authentication auth, @PathVariable UUID propertyId, @RequestHeader("Idempotency-Key") String key,
            @RequestBody(required = false) String body) {
        if (body != null && !body.isBlank()) throw new ApiProblem(400, "INVALID_REQUEST", "판매에는 본문을 보내지 않습니다. 가격은 서버가 정합니다.");
        var r = economy.sell(account(auth), propertyId, key);
        return ResponseEntity.status(r.status()).body(r.body());
    }

    @PostMapping("/property-parcels/{parcelId}/purchase")
    ResponseEntity<?> purchase(Authentication auth, @PathVariable UUID parcelId, @RequestHeader("Idempotency-Key") String key,
            @RequestParam(required = false) Long expectedPrice, @RequestBody(required = false) String body) {
        if (body != null && !body.isBlank()) throw new ApiProblem(400, "INVALID_REQUEST", "구매 요청에는 본문을 보내지 않습니다. 가격은 서버가 정합니다.");
        // expectedPrice (선택): 판단 때 본 가격. 결제 순간 서버 가격과 다르면 409 PRICE_CHANGED (가격은 여전히 서버가 정함)
        var r = properties.purchase(account(auth), parcelId, key, expectedPrice);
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
        var items = body.items().stream().map(i -> new PropertyService.Placement(i.itemId(), i.x(), i.z(), i.rot(), i.floor() == null ? 0 : i.floor(), i.shelf() == null ? 0 : i.shelf())).toList();
        return properties.saveLayout(account(auth), spaceId, body.layoutVersion(), items);
    }

    @PutMapping("/me/spaces/{spaceId}/wallpaper")
    ResponseEntity<?> wallpaper(Authentication auth, @PathVariable UUID spaceId, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Paint body) {
        return paint(auth, spaceId, HomeDecorService.Part.WALLPAPER, body, key);
    }

    @PutMapping("/me/spaces/{spaceId}/floor")
    ResponseEntity<?> floor(Authentication auth, @PathVariable UUID spaceId, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Paint body) {
        return paint(auth, spaceId, HomeDecorService.Part.FLOOR, body, key);
    }

    @PutMapping("/me/spaces/{spaceId}/door")
    ResponseEntity<?> door(Authentication auth, @PathVariable UUID spaceId, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Paint body) {
        return paint(auth, spaceId, HomeDecorService.Part.DOOR, body, key);
    }

    @PutMapping("/me/spaces/{spaceId}/stairs")
    ResponseEntity<?> stairs(Authentication auth, @PathVariable UUID spaceId, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Paint body) {
        return paint(auth, spaceId, HomeDecorService.Part.STAIRS, body, key);
    }

    @PutMapping("/me/spaces/{spaceId}/window")
    ResponseEntity<?> window(Authentication auth, @PathVariable UUID spaceId, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Paint body) {
        return paint(auth, spaceId, HomeDecorService.Part.WINDOW, body, key);
    }

    private ResponseEntity<?> paint(Authentication auth, UUID spaceId, HomeDecorService.Part part, Paint body, String key) {
        var r = decor.paint(account(auth), spaceId, part, body.color(), body.pattern(), key);
        return ResponseEntity.status(r.status()).body(r.body());
    }
}
