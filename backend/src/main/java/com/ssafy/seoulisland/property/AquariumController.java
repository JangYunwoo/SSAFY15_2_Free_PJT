package com.ssafy.seoulisland.property;

import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.boat.BoatAquariumEvents;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 집 수족관 API (로그인 필요).
 * <ul>
 *   <li>{@code GET  /api/v1/spaces/{spaceId}/aquarium} — 수용량 · 수족관 · 물고기 (방문자도)</li>
 *   <li>{@code POST /api/v1/spaces/{spaceId}/aquarium/fish {catchId}} — 가방 → 수족관 (주인만 · Idempotency-Key)</li>
 *   <li>{@code POST /api/v1/spaces/{spaceId}/aquarium/fish/{catchId}/take} — 수족관 → 가방 (물고기 주인 · Idempotency-Key)</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/v1/spaces/{spaceId}/aquarium")
public class AquariumController {
    private final AquariumService service;
    private final BoatAquariumEvents events;

    public AquariumController(AquariumService service, BoatAquariumEvents events) {
        this.service = service;
        this.events = events;
    }

    private static UUID account(Authentication auth) { return ((PlayerPrincipal) auth.getPrincipal()).accountId(); }

    @GetMapping
    Map<String, Object> view(Authentication auth, @PathVariable UUID spaceId) { return service.view(account(auth), spaceId); }

    @GetMapping("/records")
    Map<String, Object> records(Authentication auth, @PathVariable UUID spaceId) { return service.records(account(auth), spaceId); }

    @PostMapping("/fish")
    ResponseEntity<Object> put(Authentication auth, @PathVariable UUID spaceId, @RequestHeader("Idempotency-Key") String key,
            @RequestBody(required = false) AquariumService.PutRequest body) {
        UUID a = account(auth);
        return observed(a, "AQUARIUM_PUT", () -> service.put(a, spaceId, key, body));
    }

    @PostMapping("/fish/{catchId}/take")
    ResponseEntity<Object> take(Authentication auth, @PathVariable UUID spaceId, @PathVariable UUID catchId,
            @RequestHeader("Idempotency-Key") String key) {
        UUID a = account(auth);
        return observed(a, "AQUARIUM_TAKE", () -> service.take(a, spaceId, catchId, key));
    }

    private ResponseEntity<Object> observed(UUID account, String action, Supplier<AquariumService.Outcome> call) {
        AquariumService.Outcome out;
        try {
            out = call.get();
        } catch (ApiProblem e) {
            quietly(() -> events.failed(account, action, e.code()));
            throw e;
        }
        if (out.duplicate()) quietly(() -> events.duplicate(account, action));
        return ResponseEntity.status(out.status()).body(out.body());
    }

    private static void quietly(Runnable r) {
        try { r.run(); } catch (RuntimeException ignored) { /* 관측 기록 실패는 사용자 요청과 상관없음 */ }
    }
}
