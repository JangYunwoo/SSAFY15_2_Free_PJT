package com.ssafy.seoulisland.customization;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.customization.IdempotentOperations.Result;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import tools.jackson.databind.JsonNode;

/**
 * 차량 디자인 사용권 거래 (12단계).
 *
 * <pre>
 * GET    /api/v1/design-listings                      -> 200 지금 파는 디자인 (맞는 차종 · 내 글 · 이미 삼)
 * POST   /api/v1/design-listings                      -> 201 내 preset 지금 버전 팔기 (Idempotency-Key)
 * DELETE /api/v1/design-listings/{id}                 -> 200 판매 멈춤 (산 사람 사용권은 그대로)
 * POST   /api/v1/design-listings/{id}/purchase        -> 201 사용권 사기 (Idempotency-Key)
 * GET    /api/v1/me/design-licenses                   -> 200 내가 산 디자인
 * POST   /api/v1/design-licenses/{id}/apply           -> 201 산 디자인을 내 차 preset 으로 (Idempotency-Key)
 * </pre>
 */
@RestController
public class DesignMarketController {

    private final DesignMarketService market;
    private final CustomizationService customizations;

    public DesignMarketController(DesignMarketService market, CustomizationService customizations) {
        this.market = market;
        this.customizations = customizations;
    }

    @GetMapping("/api/v1/design-listings")
    public Map<String, Object> listings(@CurrentPlayer PlayerPrincipal me) {
        return Map.of("items", market.listings(me.playerId()));
    }

    @PostMapping("/api/v1/design-listings")
    public ResponseEntity<JsonNode> list(@CurrentPlayer PlayerPrincipal me,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody(required = false) DesignMarketService.ListRequest request) {
        return respond(market.list(me.playerId(), idempotencyKey, request));
    }

    @DeleteMapping("/api/v1/design-listings/{listingId}")
    public Map<String, Object> stop(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID listingId) {
        return market.stop(me.playerId(), listingId);
    }

    @PostMapping("/api/v1/design-listings/{listingId}/purchase")
    public ResponseEntity<JsonNode> purchase(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID listingId,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey) {
        return respond(market.purchase(me.playerId(), listingId, idempotencyKey));
    }

    @GetMapping("/api/v1/me/design-licenses")
    public Map<String, List<Map<String, Object>>> licenses(@CurrentPlayer PlayerPrincipal me) {
        return Map.of("items", market.licenses(me.playerId()));
    }

    @PostMapping("/api/v1/design-licenses/{licenseId}/apply")
    public ResponseEntity<JsonNode> apply(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID licenseId,
            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestBody(required = false) CustomizationDtos.ApplyLicenseRequest request) {
        return respond(customizations.applyLicense(me.playerId(), licenseId, idempotencyKey, request));
    }

    private static ResponseEntity<JsonNode> respond(Result result) {
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
