package com.ssafy.seoulisland.fishing;

import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1/fishing")
public class FishingMarketController {
    private final FishingMarketService fishing;

    public FishingMarketController(FishingMarketService fishing) { this.fishing = fishing; }

    @PostMapping("/casts")
    public ResponseEntity<?> cast(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key,
                                  @RequestBody(required = false) FishingMarketService.CastRequest body) {
        var result = fishing.cast(me, key, body);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @PostMapping("/casts/{id}/claim")
    public ResponseEntity<?> claim(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                   @RequestHeader("Idempotency-Key") String key,
                                   @RequestBody(required = false) FishingMarketService.HookResult body) {
        var result = fishing.claim(me, id, key, body);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @GetMapping("/catches")
    public Map<String, Object> inventory(@CurrentPlayer PlayerPrincipal me) { return fishing.inventory(me); }

    @PostMapping("/catches/{id}/sell")
    public ResponseEntity<?> sell(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                  @RequestHeader("Idempotency-Key") String key) {
        var result = fishing.sell(me, id, key);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @PostMapping("/catches/sell-all")
    public ResponseEntity<?> sellAll(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key) {
        var result = fishing.sellAll(me, key);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @PostMapping("/catches/{id}/showcase")
    public Map<String, Object> showcase(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        return fishing.showcase(me, id);
    }
}
