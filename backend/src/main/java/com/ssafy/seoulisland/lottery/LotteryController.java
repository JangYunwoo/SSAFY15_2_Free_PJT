package com.ssafy.seoulisland.lottery;

import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

/**
 * 동글스울 은행 로또 (회원만).
 *
 * <pre>
 * GET  /api/v1/lottery           지금 회차 · 지난 추첨 결과 · 내 표 · 규칙
 * POST /api/v1/lottery/tickets   { roundNo, numbers: [4개] } + Idempotency-Key → 201
 * </pre>
 *
 * 가격·당첨 여부는 서버가 정한다. 본문에 다른 필드가 오면 400 이다.
 */
@RestController
@RequestMapping("/api/v1")
public class LotteryController {
    private final LotteryService lottery;
    public LotteryController(LotteryService lottery) { this.lottery = lottery; }
    private UUID account(Authentication auth) { return ((com.ssafy.seoulisland.identity.auth.PlayerPrincipal) auth.getPrincipal()).accountId(); }

    record Buy(@NotNull Integer roundNo, @NotNull List<Integer> numbers) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }

    @GetMapping("/lottery") Object status(Authentication auth) { return lottery.status(account(auth)); }

    /** 표 한 장 사기. 같은 Idempotency-Key 로 다시 보내면 한 번만 빠진다. */
    @PostMapping("/lottery/tickets")
    ResponseEntity<?> buy(Authentication auth, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Buy body) {
        var r = lottery.buy(account(auth), body.roundNo(), body.numbers(), key);
        return ResponseEntity.status(r.status()).body(r.body());
    }

    /** 은행 창구에서 아직 안 받은 당첨금 받기. 같은 Idempotency-Key 로 다시 보내면 한 번만 들어간다. */
    @PostMapping("/lottery/claims")
    ResponseEntity<?> claim(Authentication auth, @RequestHeader("Idempotency-Key") String key) {
        var r = lottery.claim(account(auth), key);
        return ResponseEntity.status(r.status()).body(r.body());
    }
}
