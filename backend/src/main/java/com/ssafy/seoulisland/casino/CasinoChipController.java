package com.ssafy.seoulisland.casino;

import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1/casino/chips")
public class CasinoChipController {
    private final CasinoChipService chips;

    public CasinoChipController(CasinoChipService chips) { this.chips = chips; }

    @GetMapping
    public Map<String, Object> balance(@CurrentPlayer PlayerPrincipal me) { return chips.balance(me); }

    @PostMapping("/exchange")
    public ResponseEntity<?> exchange(@CurrentPlayer PlayerPrincipal me,
                                      @RequestBody CasinoChipService.ExchangeRequest request,
                                      @RequestHeader("Idempotency-Key") String key) {
        var result = chips.exchange(me, request, key);
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
