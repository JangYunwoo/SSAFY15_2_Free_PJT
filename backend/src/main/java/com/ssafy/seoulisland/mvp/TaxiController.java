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
    /** x,z: 일반 목적지의 내릴 자리 (서버가 요금을 다시 계산함). 내 부동산(parcelId)은 비워 둠 */
    record Ride(@NotBlank @Size(max=60) String destination,@NotNull Long fare,UUID parcelId,Double x,Double z) { @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key,Object value) { throw new IllegalArgumentException("알 수 없는 필드: "+key); } }

    /** 택시 요금 내기. 같은 Idempotency-Key 로 다시 보내면 한 번만 빠진다. */
    @PostMapping("/taxi-rides")
    ResponseEntity<?> ride(Authentication auth,@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody Ride body) {
        var r=taxi.ride(account(auth),body.destination().strip(),body.fare(),key,body.parcelId(),body.x(),body.z());
        return ResponseEntity.status(r.status()).body(r.body());
    }
}
