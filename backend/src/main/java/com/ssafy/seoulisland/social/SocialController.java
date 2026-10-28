package com.ssafy.seoulisland.social;

import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 📱 폰 친구 · 1:1 메시지 (회원만).
 *
 * <pre>
 * GET    /api/v1/me/friends                        친구(접속 · 안 읽은 수 · 마지막 메시지) · 받은 신청 · 보낸 신청
 * POST   /api/v1/me/friends/requests               { nickname } → 201 { status: PENDING | ACCEPTED, friend }
 * POST   /api/v1/me/friends/{playerId}/accept      받은 신청 수락 → { status, friend }
 * DELETE /api/v1/me/friends/{playerId}             거절 · 신청 취소 · 친구 끊기 → 204
 * GET    /api/v1/me/messages/{playerId}?before=id  대화 30개 (받은 것은 읽음 처리) → { friend, items, more }
 * POST   /api/v1/me/messages/{playerId}            { text } → 201 { id, mine, text, at }
 * POST   /api/v1/me/friends/{playerId}/flowers     꽃다발 하나 주기 (Idempotency-Key) → { friend, bond, bouquets }
 * </pre>
 *
 * 행위자는 세션에서만 나온다. 본문에 다른 필드가 오면 400 이다.
 */
@RestController
@RequestMapping("/api/v1/me")
public class SocialController {
    private final SocialService social;
    public SocialController(SocialService social) { this.social = social; }
    private UUID me(Authentication auth) { return ((PlayerPrincipal) auth.getPrincipal()).playerId(); }

    record Request(@NotNull String nickname) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }
    record Send(@NotNull String text) {
        @com.fasterxml.jackson.annotation.JsonAnySetter public void unknown(String key, Object value) { throw new IllegalArgumentException("알 수 없는 필드: " + key); }
    }

    @GetMapping("/friends") Object friends(Authentication auth) { return social.friends(me(auth)); }

    @PostMapping("/friends/requests")
    ResponseEntity<?> request(Authentication auth, @Valid @RequestBody Request body) {
        return ResponseEntity.status(201).body(social.request(me(auth), body.nickname()));
    }

    @PostMapping("/friends/{playerId}/accept")
    Object accept(Authentication auth, @PathVariable UUID playerId) { return social.accept(me(auth), playerId); }

    @DeleteMapping("/friends/{playerId}")
    ResponseEntity<?> remove(Authentication auth, @PathVariable UUID playerId) {
        social.remove(me(auth), playerId);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/friends/{playerId}/flowers")
    ResponseEntity<?> flower(Authentication auth, @PathVariable UUID playerId, @RequestHeader("Idempotency-Key") String key) {
        var result = social.giveFlower(me(auth), playerId, key);
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @GetMapping("/messages/{playerId}")
    Object messages(Authentication auth, @PathVariable UUID playerId, @RequestParam(required = false) Long before) {
        return social.messages(me(auth), playerId, before);
    }

    @PostMapping("/messages/{playerId}")
    ResponseEntity<?> send(Authentication auth, @PathVariable UUID playerId, @Valid @RequestBody Send body) {
        return ResponseEntity.status(201).body(social.send(me(auth), playerId, body.text()));
    }
}
