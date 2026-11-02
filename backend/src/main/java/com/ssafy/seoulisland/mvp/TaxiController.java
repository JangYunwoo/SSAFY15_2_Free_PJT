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
public class TaxiController {
    private final TaxiService taxi;
    public TaxiController(TaxiService taxi) { this.taxi = taxi; }

    private UUID account(Authentication auth) { return ((PlayerPrincipal) auth.getPrincipal()).accountId(); }

    /** fare: 예전 화면이 보내던 요금. 받기만 하고 쓰지 않는다 — 요금은 서버가 정한다 (13번 9-3). */
    record Ride(@NotBlank @Size(max = 60) String destination, Long fare, UUID parcelId,
            Double x, Double z, @Size(max = 80) String placeCode) {
        @com.fasterxml.jackson.annotation.JsonAnySetter
        public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }

    @PostMapping("/taxi-rides")
    ResponseEntity<?> ride(Authentication auth, @RequestHeader("Idempotency-Key") String key,
            @Valid @RequestBody Ride body) {
        var result = taxi.ride(account(auth), body.destination().strip(), key,
                body.parcelId(), body.x(), body.z(), body.placeCode());
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
