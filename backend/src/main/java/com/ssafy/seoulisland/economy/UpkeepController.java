package com.ssafy.seoulisland.economy;

import java.time.Instant;
import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * GET  /api/v1/me/upkeep         이번 주 집 · 차 유지비 청구서 · 정산 여부 · 최근 정산
 * POST /api/v1/me/upkeep/settle  이번 주 유지비 내기 (Idempotency-Key 필수, 금액은 서버가 정한다)
 */
@RestController
public class UpkeepController {
    private final UpkeepService upkeep;

    public UpkeepController(UpkeepService upkeep) {
        this.upkeep = upkeep;
    }

    @GetMapping("/api/v1/me/upkeep")
    public Map<String, Object> view(@CurrentPlayer PlayerPrincipal me) {
        return upkeep.view(me.playerId(), Instant.now());
    }

    @PostMapping("/api/v1/me/upkeep/settle")
    public ResponseEntity<?> settle(@CurrentPlayer PlayerPrincipal me, @RequestHeader("Idempotency-Key") String key) {
        var result = upkeep.settle(me.playerId(), key, Instant.now());
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
