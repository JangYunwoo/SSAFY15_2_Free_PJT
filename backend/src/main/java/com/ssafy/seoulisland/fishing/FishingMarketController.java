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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1/fishing")
public class FishingMarketController {
    private final FishingMarketService fishing;
    private final FishingLiveBite live;
    private final FishingRodService rods;

    public FishingMarketController(FishingMarketService fishing, FishingLiveBite live, FishingRodService rods) {
        this.rods = rods;
        this.fishing = fishing;
        this.live = live;
    }

    @GetMapping("/rod")
    public Map<String, Object> rod(@CurrentPlayer PlayerPrincipal me) { return rods.state(me); }

    @PostMapping("/rod/attempt")
    public Map<String, Object> rodAttempt(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key) {
        return rods.state(me);
    }

    @PostMapping("/rod/repair")
    public Map<String, Object> repair(@CurrentPlayer PlayerPrincipal me) { return rods.startRepair(me); }

    @PostMapping("/rod/repair/{id}/finish")
    public Map<String, Object> finishRepair(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        return rods.finishRepair(me, id);
    }

    @PostMapping("/casts/{id}/cancel")
    public Map<String, Object> cancel(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        return rods.cancelCast(me, id);
    }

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

    /** 실시간 입질: 처음 당기기 (서버 시계로 진짜 입질과 비교, 일찍 · 늦게면 달아남) */
    @PostMapping("/casts/{id}/hook")
    public Map<String, Object> hook(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        return live.hook(me, id);
    }

    /** 실시간 입질 신호를 놓친 화면용: 지금까지 일어난 일만 */
    @GetMapping("/casts/{id}/signal")
    public Map<String, Object> signal(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        return live.signal(me.playerId(), id);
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
    public Map<String, Object> showcase(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                        @RequestParam(name = "auto", defaultValue = "false") boolean auto) {
        return fishing.showcase(me, id, !auto);
    }
}
