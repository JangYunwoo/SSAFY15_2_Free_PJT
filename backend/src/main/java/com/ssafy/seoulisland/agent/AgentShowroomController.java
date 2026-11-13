package com.ssafy.seoulisland.agent;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.ResponseEntity;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
@RestController
public class AgentShowroomController {
    private final AgentShowroom showroom;
    public AgentShowroomController(AgentShowroom showroom){this.showroom=showroom;}
    @GetMapping("/api/v1/agent/showroom")
    public java.util.Map<String,Object> offers(@CurrentPlayer PlayerPrincipal me){return showroom.offers(me);}
    @PostMapping("/api/v1/agent/showroom/{code}/purchase")
    public ResponseEntity<?> buy(@CurrentPlayer PlayerPrincipal me,@PathVariable String code,@RequestHeader("Idempotency-Key") String key){var r=showroom.buy(me,code,key);return ResponseEntity.status(r.status()).body(r.body());}
}
