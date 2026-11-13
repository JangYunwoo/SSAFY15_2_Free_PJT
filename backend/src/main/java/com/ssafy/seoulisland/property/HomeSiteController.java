package com.ssafy.seoulisland.property;

import java.util.Map;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 배치형 단독주택 (규칙 shared/home-sites.json · {@link HomeSiteService}).
 *
 * <pre>
 * GET  /api/v1/home-sites                                  섬에 선 집 전부 [{ propertyId, spaceId, ownerName, x, z, rot, style, roof, wall, revision, level }] (손님도)
 *                                                          spaceId 로 로그인한 누구나 들어가 구경 (POST /spaces/{spaceId}/enter · 가구는 주인만)
 * GET  /api/v1/home-sites/spot-check?x&z&rot&ignore?        { ok, reason } 놓기와 같은 자리 판정 (잠금 · 돈 없음, 로그인 필요)
 * POST /api/v1/home-sites/purchase                         Idempotency-Key, { roof, wall } → 201 { propertyId, spaceId, price, coinBalance, look, placement:null }
 *                                                          409 HOME_LIMIT_REACHED | PROPERTY_LIMIT_REACHED · 422 INSUFFICIENT_COIN · 400 INVALID_HOME_LOOK
 * PUT  /api/v1/me/properties/{propertyId}/home-placement   Idempotency-Key, { x, z, rot, style?, roof, wall } → 200 { propertyId, placement, fee, coinBalance }
 *                                                          처음 놓기 무료 · 옮기면 이사비 · 모양 · 색만 바꾸면 색칠비 · 같으면 아무것도 안 함
 *                                                          style 을 안 보내면 지금 모양 그대로 (처음 놓으면 기본 모양)
 *                                                          400 INVALID_HOME_SPOT | INVALID_HOME_LOOK · 422 HOME_SPOT_BLOCKED{reason} | INSUFFICIENT_COIN
 *                                                          409 HOME_SPOT_TAKEN | NOT_ON_ISLAND | HOME_PLACEMENT_BANNED{until} | PROPERTY_SUSPENDED | PROPERTY_ALREADY_SOLD · 404 PROPERTY_NOT_OWNED
 * POST /api/v1/me/properties/{propertyId}/home-expansion  Idempotency-Key, { level } → 200 { propertyId, homeLevel, price, coinBalance, revision }
 *                                                          level = 넓힐 단계 (지금 + 1) · 값은 shared/home-sites.json levels[level-1].price · 4단계부터 2층집
 *                                                          409 HOME_LEVEL_CHANGED{homeLevel} | HOME_MAX_LEVEL | PROPERTY_SUSPENDED | PROPERTY_ALREADY_SOLD · 422 INSUFFICIENT_COIN · 404 PROPERTY_NOT_OWNED
 * </pre>
 */
@RestController
@RequestMapping("/api/v1")
public class HomeSiteController {
    private final HomeSiteService homes;

    public HomeSiteController(HomeSiteService homes) { this.homes = homes; }

    record Look(String roof, String wall) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    record Spot(@NotNull Double x, @NotNull Double z, @NotNull Integer rot, String style, String roof, String wall) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }

    record Expand(@NotNull Integer level) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }

    private UUID account(Authentication auth) { return ((com.ssafy.seoulisland.identity.auth.PlayerPrincipal) auth.getPrincipal()).accountId(); }

    @GetMapping("/home-sites")
    Map<String, Object> list() { return homes.list(); }

    /** 자리 미리 보기 (놓기와 같은 판정 · 잠금 · 돈 없음) → { ok, reason } */
    @GetMapping("/home-sites/spot-check")
    Map<String, Object> spotCheck(@RequestParam double x, @RequestParam double z, @RequestParam int rot, @RequestParam(required = false) UUID ignore) {
        return homes.checkSpot(x, z, rot, ignore);
    }

    @PostMapping("/home-sites/purchase")
    ResponseEntity<?> purchase(Authentication auth, @RequestHeader("Idempotency-Key") String key, @RequestBody Look body) {
        var r = homes.purchase(account(auth), body.roof(), body.wall(), key);
        return ResponseEntity.status(r.status()).body(r.body());
    }

    @PutMapping("/me/properties/{propertyId}/home-placement")
    ResponseEntity<?> place(Authentication auth, @PathVariable UUID propertyId, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Spot body) {
        var r = homes.place(account(auth), propertyId, body.x(), body.z(), body.rot(), body.style(), body.roof(), body.wall(), key);
        return ResponseEntity.status(r.status()).body(r.body());
    }

    @PostMapping("/me/properties/{propertyId}/home-expansion")
    ResponseEntity<?> expand(Authentication auth, @PathVariable UUID propertyId, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Expand body) {
        var r = homes.expand(account(auth), propertyId, body.level(), key);
        return ResponseEntity.status(r.status()).body(r.body());
    }
}
