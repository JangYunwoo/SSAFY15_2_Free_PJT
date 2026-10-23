package com.ssafy.seoulisland.casino.roulette;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1/casino/roulette")
public class RouletteController {
    private final RouletteService service;
    public RouletteController(RouletteService service) { this.service = service; }
    public record Action(String kind, Long amount) {}

    @GetMapping public Map<String, Object> state(@CurrentPlayer PlayerPrincipal me) { return service.state(me); }
    @PostMapping("/join") public Map<String, Object> join(@CurrentPlayer PlayerPrincipal me) { return service.join(me); }
    @PostMapping("/leave") public Map<String, Object> leave(@CurrentPlayer PlayerPrincipal me) { return service.leave(me); }
    @PostMapping("/actions")
    public Map<String, Object> action(@CurrentPlayer PlayerPrincipal me, @RequestBody Action body,
            @RequestHeader(value = "Idempotency-Key", required = false) String key) {
        return service.action(me, body.kind(), key, body.amount());
    }
}
