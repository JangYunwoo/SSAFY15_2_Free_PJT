package com.ssafy.seoulisland.racing.multi;

import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 실시간 멀티 카트 레이스 방 (18단계, 회원). 진행은 WebSocket /ws/kart-race/{roomId}. */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.RACING)
@RestController
@RequestMapping("/api/v1/kart-rooms")
public class KartRoomController {
    private final KartRoomService service;

    public KartRoomController(KartRoomService service) {
        this.service = service;
    }

    public record Create(String name, String kind, String track, Integer capacity, String modelCode) {
    }

    public record Join(String modelCode) {
    }

    @GetMapping
    Object rooms(@RequestParam(required = false) String track) {
        return Map.of("items", service.list(track));
    }

    @GetMapping("/me")
    ResponseEntity<?> me(@CurrentPlayer PlayerPrincipal me) {
        Object r = service.me(me.playerId());
        return r == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(r);
    }

    @PostMapping
    Object create(@CurrentPlayer PlayerPrincipal me, @RequestBody Create body) {
        return service.create(me, body.name(), body.kind(), body.track(), body.capacity(), body.modelCode());
    }

    @PostMapping("/{id}/join")
    Object join(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody(required = false) Join body) {
        return service.join(me, id, body == null ? null : body.modelCode());
    }

    @PostMapping("/{id}/leave")
    Object leave(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        service.leave(me.playerId(), id);
        return Map.of("ok", true);
    }

    @ExceptionHandler(ApiProblem.class)
    ResponseEntity<?> problem(ApiProblem ex) {
        return ResponseEntity.status(ex.status()).body(Map.of("code", ex.code(), "message", ex.getMessage()));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    ResponseEntity<?> invalid(IllegalArgumentException ex) {
        return ResponseEntity.badRequest().body(Map.of("code", "KART_ROOM_INVALID", "message", ex.getMessage()));
    }
}
