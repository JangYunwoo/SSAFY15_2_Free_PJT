package com.ssafy.seoulisland.mvp;

import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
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

    record Ride(@NotBlank @Size(max = 60) String destination, @NotNull Long fare, UUID parcelId,
            Double x, Double z, @Size(max = 80) String placeCode) {
        @com.fasterxml.jackson.annotation.JsonAnySetter
        public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }

    @PostMapping("/taxi-rides")
    ResponseEntity<?> ride(Authentication auth, @RequestHeader("Idempotency-Key") String key,
            @Valid @RequestBody Ride body) {
        var result = taxi.ride(account(auth), body.destination().strip(), body.fare(), key,
                body.parcelId(), body.x(), body.z(), body.placeCode());
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
