package com.ssafy.seoulisland.casino;

import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1/casino/slots")
public class CasinoSlotController {
    private final CasinoSlotService slots;
    public CasinoSlotController(CasinoSlotService slots) { this.slots=slots; }
    @GetMapping public Map<String,Object> status(@CurrentPlayer PlayerPrincipal me) { return slots.status(me); }
    @PostMapping("/spins") public ResponseEntity<?> spin(@CurrentPlayer PlayerPrincipal me,
            @RequestHeader(value="Idempotency-Key",required=false) String key) {
        var result=slots.spin(me,key);
        return ResponseEntity.status(result.status()).body(result.body());
    }
}
