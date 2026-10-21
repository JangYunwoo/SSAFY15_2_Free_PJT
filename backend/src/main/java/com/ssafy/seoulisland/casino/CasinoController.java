package com.ssafy.seoulisland.casino;

import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1/casino")
public class CasinoController {
    private final CasinoService casino;
    public CasinoController(CasinoService casino) { this.casino = casino; }
    private UUID account(Authentication auth) { return ((PlayerPrincipal) auth.getPrincipal()).accountId(); }

    @GetMapping Object status() { return casino.status(); }

    @PostMapping("/spins") ResponseEntity<?> spin(Authentication auth, @RequestHeader("Idempotency-Key") String key) {
        var result = casino.spin(account(auth), key);
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
