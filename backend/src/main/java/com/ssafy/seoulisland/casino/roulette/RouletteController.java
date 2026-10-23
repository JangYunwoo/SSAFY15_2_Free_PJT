package com.ssafy.seoulisland.casino.roulette;

import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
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
    public record Create(String name, String password) {}
    public record Join(String password) {}

    @GetMapping("/rooms") public Map<String, Object> rooms(@CurrentPlayer PlayerPrincipal me) { return service.list(me); }
    @GetMapping("/me") public ResponseEntity<?> state(@CurrentPlayer PlayerPrincipal me) {
        var current = service.state(me);
        return current == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(current);
    }
    @PostMapping("/rooms") public Map<String, Object> create(@CurrentPlayer PlayerPrincipal me, @RequestBody Create body) {
        return service.create(me, body.name(), body.password());
    }
    @PostMapping("/rooms/{id}/join") public Map<String, Object> join(@CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID id, @RequestBody Join body) { return service.join(me, id, body.password()); }
    @PostMapping("/leave") public Map<String, Object> leave(@CurrentPlayer PlayerPrincipal me) {
        service.leave(me);
        return Map.of("ok", true);
    }
    @PostMapping("/actions")
    public Map<String, Object> action(@CurrentPlayer PlayerPrincipal me, @RequestBody Action body,
            @RequestHeader(value = "Idempotency-Key", required = false) String key) {
        return service.action(me, body.kind(), key, body.amount());
    }
}
