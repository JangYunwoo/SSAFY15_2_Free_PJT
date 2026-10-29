package com.ssafy.seoulisland.farm;

import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.mvp.BusinessOperations;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * 텃밭 API (docs/designs/farming-mvp.md §4). 바꾸는 요청은 모두 Idempotency-Key 를 받는다.
 *
 * <pre>
 * GET  /api/v1/me/farms                                   내 농지 · 칸 상태 · 텃밭 아이템 수량
 * POST /api/v1/me/farms/{farmId}/plots/{slot}/plant       {cropCode}
 * POST /api/v1/me/farms/{farmId}/plots/{slot}/water
 * POST /api/v1/me/farms/{farmId}/plots/{slot}/fertilize   비료 1개로 지금 단계 바로 끝내기
 * POST /api/v1/me/farms/{farmId}/plots/{slot}/harvest
 * POST /api/v1/me/farms/{farmId}/expand
 * POST /api/v1/me/farm-shop/seeds                         {cropCode, quantity}
 * POST /api/v1/me/farm-shop/fertilizer                    {quantity}
 * POST /api/v1/me/farm-shop/crops/sell                    {itemCode, quantity}
 * POST /api/v1/me/farm-lots                               농장 빌딩 텃밭 분양받기 (빈 칸 중 가장 아래, 없으면 새 칸)
 * GET  /api/v1/me/farm-lots?floor=N                       농장 빌딩 N층 텃밭들 · 층 수
 * </pre>
 *
 * 밭 앞에서만 심기 · 물주기 · 수확을 띄우는 것은 클라이언트 UX 다. 서버는 플레이어 위치를 믿을 수 없어 강제하지 않는다.
 */
@RestController
@RequestMapping("/api/v1/me")
public class FarmController {
    private final FarmService farms;

    public FarmController(FarmService farms) { this.farms = farms; }

    private UUID account(Authentication auth) { return ((com.ssafy.seoulisland.identity.auth.PlayerPrincipal) auth.getPrincipal()).accountId(); }

    private static ResponseEntity<?> reply(BusinessOperations.Result r) { return ResponseEntity.status(r.status()).body(r.body()); }

    record Plant(@NotNull @Size(max = 40) String cropCode) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    record Seeds(@NotNull @Size(max = 40) String cropCode, @NotNull Integer quantity) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    record Fertilizer(@NotNull Integer quantity) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    record Sell(@NotNull @Size(max = 60) String itemCode, @NotNull Integer quantity) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }

    @GetMapping("/farms")
    Object mine(Authentication auth) { return farms.mine(account(auth)); }

    @PostMapping("/farms/{farmId}/plots/{slot}/plant")
    ResponseEntity<?> plant(Authentication auth, @PathVariable UUID farmId, @PathVariable int slot,
                            @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Plant body) {
        return reply(farms.plant(account(auth), farmId, slot, body.cropCode(), key));
    }

    @PostMapping("/farms/{farmId}/plots/{slot}/water")
    ResponseEntity<?> water(Authentication auth, @PathVariable UUID farmId, @PathVariable int slot, @RequestHeader("Idempotency-Key") String key) {
        return reply(farms.water(account(auth), farmId, slot, key));
    }

    @PostMapping("/farms/{farmId}/plots/{slot}/fertilize")
    ResponseEntity<?> fertilize(Authentication auth, @PathVariable UUID farmId, @PathVariable int slot, @RequestHeader("Idempotency-Key") String key) {
        return reply(farms.fertilize(account(auth), farmId, slot, key));
    }

    @PostMapping("/farms/{farmId}/plots/{slot}/harvest")
    ResponseEntity<?> harvest(Authentication auth, @PathVariable UUID farmId, @PathVariable int slot, @RequestHeader("Idempotency-Key") String key) {
        return reply(farms.harvest(account(auth), farmId, slot, key));
    }

    @PostMapping("/farms/{farmId}/expand")
    ResponseEntity<?> expand(Authentication auth, @PathVariable UUID farmId, @RequestHeader("Idempotency-Key") String key) {
        return reply(farms.expand(account(auth), farmId, key));
    }

    @PostMapping("/farm-shop/seeds")
    ResponseEntity<?> seeds(Authentication auth, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Seeds body) {
        return reply(farms.buySeeds(account(auth), body.cropCode(), body.quantity(), key));
    }

    @PostMapping("/farm-shop/fertilizer")
    ResponseEntity<?> fertilizer(Authentication auth, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Fertilizer body) {
        return reply(farms.buyFertilizer(account(auth), body.quantity(), key));
    }

    @PostMapping("/farm-shop/crops/sell")
    ResponseEntity<?> sell(Authentication auth, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Sell body) {
        return reply(farms.sellCrops(account(auth), body.itemCode(), body.quantity(), key));
    }

    @PostMapping("/farm-lots")
    ResponseEntity<?> claim(Authentication auth, @RequestHeader("Idempotency-Key") String key) {
        return reply(farms.claim(account(auth), key));
    }

    @GetMapping("/farm-lots")
    Object floor(Authentication auth, @RequestParam(defaultValue = "1") int floor) { return farms.floor(account(auth), floor); }
}
