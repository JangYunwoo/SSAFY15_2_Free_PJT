package com.ssafy.seoulisland.booth;

import java.util.Map;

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

/** 농부의마켓 부스 사기 · 팔기 ({@link MarketBoothService}) */
@RestController
@RequestMapping("/api/v1/me/market-booths")
public class MarketBoothController {
    private final MarketBoothService booths;

    public MarketBoothController(MarketBoothService booths) { this.booths = booths; }

    @GetMapping("/{booth}")
    public Map<String, Object> view(@CurrentPlayer PlayerPrincipal me, @PathVariable String booth) { return booths.view(me, booth); }

    @PostMapping("/{booth}/sell")
    public ResponseEntity<?> sell(@CurrentPlayer PlayerPrincipal me, @PathVariable String booth,
                                  @RequestBody MarketBoothService.SellRequest body, @RequestHeader("Idempotency-Key") String key) {
        var result = booths.sell(me, booth, body, key);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @PostMapping("/{booth}/buy")
    public ResponseEntity<?> buy(@CurrentPlayer PlayerPrincipal me, @PathVariable String booth,
                                 @RequestBody MarketBoothService.BuyRequest body, @RequestHeader("Idempotency-Key") String key) {
        var result = booths.buy(me, booth, body, key);
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
