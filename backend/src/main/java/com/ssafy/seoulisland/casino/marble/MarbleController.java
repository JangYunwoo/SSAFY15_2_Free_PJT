package com.ssafy.seoulisland.casino.marble;

import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/** 동글마블 API — 홀덤(/casino/poker)과 같은 모양 */
@RestController
@RequestMapping("/api/v1/casino/marble")
public class MarbleController {
    private final MarbleService service;
    public MarbleController(MarbleService service) { this.service = service; }

    public record Create(String name, Integer capacity, Integer rounds, Long stake, Map<String, Object> look, MarbleRules.Currency currency) {}
    public record Join(Map<String, Object> look) {}
    public record Window(String windowId) {}

    @GetMapping("/rooms") public Object rooms(@CurrentPlayer PlayerPrincipal me) { return service.list(me); }

    @GetMapping("/me")
    public ResponseEntity<?> me(@CurrentPlayer PlayerPrincipal me, @RequestHeader(value = "X-Casino-Window", required = false) String windowId) {
        var room = service.me(me, windowId);
        return room == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(room);
    }

    @PostMapping("/rooms")
    public Object create(@CurrentPlayer PlayerPrincipal me, @RequestBody Create body) {
        return service.create(me, body.name(), body.capacity() == null ? MarbleRules.MAX_PLAYERS : body.capacity(),
                body.rounds() == null ? MarbleRules.DEFAULT_ROUNDS : body.rounds(), body.stake() == null ? MarbleRules.DEFAULT_STAKE : body.stake(), body.look(), body.currency());
    }

    @PostMapping("/rooms/{id}/join")
    public Object join(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody(required = false) Join body) {
        return service.join(me, id, body == null ? null : body.look());
    }

    @GetMapping("/rooms/{id}")
    public Object state(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestHeader(value = "X-Casino-Window", required = false) String windowId) {
        return service.state(me, id, windowId);
    }

    @PostMapping("/rooms/{id}/window/close")
    public Object closeWindow(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody Window body) {
        service.closeWindow(me, id, body.windowId());
        return Map.of("ok", true);
    }

    @PostMapping("/rooms/{id}/actions")
    public Object action(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody MarbleService.Action body) { return service.action(me, id, body); }

    @PostMapping("/rooms/{id}/leave")
    public Object leave(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        service.leave(me, id);
        return Map.of("ok", true);
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<?> invalid(IllegalArgumentException e) {
        return ResponseEntity.status(409).body(Map.of("code", "MARBLE_INVALID_ACTION", "message", e.getMessage()));
    }
}
