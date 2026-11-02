package com.ssafy.seoulisland.mvp;

import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1")
public class CafeController {
    private final CafeService cafe;
    public CafeController(CafeService cafe) { this.cafe = cafe; }

    private UUID account(Authentication auth) { return ((PlayerPrincipal) auth.getPrincipal()).accountId(); }

    record Order(@NotBlank @Size(max = 40) String menu) {
        @com.fasterxml.jackson.annotation.JsonAnySetter
        public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }

    /** 남산 숲속 카페 주문 (사서 바로 마심) → 201 { operationId, menu, price, coinBalance } */
    @PostMapping("/cafe-orders")
    ResponseEntity<?> order(Authentication auth, @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody Order body) {
        var result = cafe.order(account(auth), body.menu().strip(), key);
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
