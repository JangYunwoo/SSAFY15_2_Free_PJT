package com.ssafy.seoulisland.casino;

import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

@RestController
@RequestMapping("/api/v1/casino/blackjack")
public class BlackjackController {
    private final BlackjackService service;
    public BlackjackController(BlackjackService service) { this.service = service; }
    public record Create(String name, String password, Boolean solo) {}
    public record Join(String password) {}
    public record Action(String kind, Long amount) {}
    public record Window(UUID windowId) {}

    @GetMapping("/rooms") public Map<String, Object> rooms(@CurrentPlayer PlayerPrincipal me) { return service.list(me); }
    @GetMapping("/me") public ResponseEntity<?> me(@CurrentPlayer PlayerPrincipal me,
            @RequestHeader(value = "X-Casino-Window", required = false) UUID windowId) {
        var state = service.state(me, windowId);
        return state == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(state);
    }
    @PostMapping("/window/close") public Map<String, Object> closeWindow(@CurrentPlayer PlayerPrincipal me,
            @RequestBody Window body) { service.closeWindow(me, body.windowId()); return Map.of("ok", true); }
    @PostMapping("/rooms") public Map<String, Object> create(@CurrentPlayer PlayerPrincipal me, @RequestBody Create body) {
        return service.create(me, body.name(), body.password(), Boolean.TRUE.equals(body.solo()));
    }
    @PostMapping("/rooms/{id}/join") public Map<String, Object> join(@CurrentPlayer PlayerPrincipal me,
            @PathVariable UUID id, @RequestBody Join body) { return service.join(me, id, body.password()); }
    @PostMapping("/leave") public Map<String, Object> leave(@CurrentPlayer PlayerPrincipal me) {
        service.leave(me); return Map.of("ok", true);
    }
    @PostMapping("/actions") public Map<String, Object> action(@CurrentPlayer PlayerPrincipal me,
            @RequestBody Action body, @RequestHeader(value = "Idempotency-Key", required = false) String key) {
        return service.action(me, body.kind(), body.amount(), key);
    }
}
