package com.ssafy.seoulisland.casino.roulette;

import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1/casino/roulette/wheel")
public class RouletteWheelController {
    private final RouletteWheelService wheel;
    public RouletteWheelController(RouletteWheelService wheel) { this.wheel = wheel; }
    public record Seat(Integer seatNo) {}
    public record Bet(UUID roundId, Long amount) {}

    @GetMapping public Map<String, Object> state(@CurrentPlayer PlayerPrincipal me) { return wheel.state(me); }
    @PostMapping("/presence") public Map<String, Object> presence(@CurrentPlayer PlayerPrincipal me) { return wheel.presence(me); }
    @PostMapping("/leave") public Map<String, Object> leave(@CurrentPlayer PlayerPrincipal me) { return wheel.leave(me); }
    @PostMapping("/seat") public Map<String, Object> seat(@CurrentPlayer PlayerPrincipal me, @RequestBody Seat body) {
        return wheel.seat(me, body.seatNo());
    }
    @PostMapping("/bets") public Map<String, Object> bet(@CurrentPlayer PlayerPrincipal me, @RequestBody Bet body,
            @RequestHeader(value="Idempotency-Key", required=false) String key) {
        return wheel.bet(me, body.roundId(), body.amount(), key);
    }
}
