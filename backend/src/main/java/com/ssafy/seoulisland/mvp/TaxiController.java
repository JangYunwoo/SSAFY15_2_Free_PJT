package com.ssafy.seoulisland.mvp;

import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class TaxiController {
    private final TaxiService taxi;
    public TaxiController(TaxiService taxi) { this.taxi=taxi; }
    private UUID account(Authentication auth) { return ((com.ssafy.seoulisland.identity.auth.PlayerPrincipal)auth.getPrincipal()).accountId(); }
    record Ride(@NotBlank @Size(max=60) String destination,@NotNull Long fare,UUID parcelId) { @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); } }

    /** 택시 요금 내기. 같은 Idempotency-Key 로 다시 보내면 한 번만 빠진다. */
    @PostMapping("/taxi-rides")
    ResponseEntity<?> ride(Authentication auth,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody Ride body) {
        var r=taxi.ride(account(auth),body.destination().strip(),body.fare(),key,body.parcelId());
        return ResponseEntity.status(r.status()).body(r.body());
    }
}
