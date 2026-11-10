package com.ssafy.seoulisland.boat;

import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 내 보트 API (로그인 필요). 보트 그림 저장 · 고치기 · 지우기는 {@code /api/v1/me/drawn-vehicles} (vehicleType BOAT).
 * <ul>
 *   <li>{@code GET  /api/v1/me/boats} — 내 보트 · 고른 보트 · 꺼낸 보트 · 선착장</li>
 *   <li>{@code PUT  /api/v1/me/boats/{id}/selected} — 탈 보트 고르기</li>
 *   <li>{@code POST /api/v1/me/boats/launch {pierId}} — 선착장에서 꺼내기 (Idempotency-Key 필수 · 이미 있으면 200 already)</li>
 *   <li>{@code POST /api/v1/me/boats/board} · {@code /disembark} · {@code /recall} — 타기 · 내리기 · 회수 (이미 그 상태면 그대로 200)</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/v1/me/boats")
public class BoatController {
    private final BoatService service;
    private final BoatAquariumEvents events;

    public BoatController(BoatService service, BoatAquariumEvents events) {
        this.service = service;
        this.events = events;
    }

    private static UUID account(Authentication auth) { return ((PlayerPrincipal) auth.getPrincipal()).accountId(); }

    @GetMapping
    Map<String, Object> overview(Authentication auth) { return service.overview(account(auth)); }

    @PutMapping("/{id}/selected")
    ResponseEntity<Object> select(Authentication auth, @PathVariable UUID id) {
        UUID a = account(auth);
        return observed(a, "BOAT_SELECT", () -> new BoatService.Outcome(200, service.select(a, id), false));
    }

    @PostMapping("/launch")
    ResponseEntity<Object> launch(Authentication auth, @RequestHeader("Idempotency-Key") String key,
            @RequestBody(required = false) BoatService.LaunchRequest body) {
        UUID a = account(auth);
        return observed(a, "BOAT_LAUNCH", () -> service.launch(a, key, body));
    }

    @PostMapping("/board")
    ResponseEntity<Object> board(Authentication auth) {
        UUID a = account(auth);
        return observed(a, "BOAT_BOARD", () -> service.board(a));
    }

    @PostMapping("/disembark")
    ResponseEntity<Object> disembark(Authentication auth) {
        UUID a = account(auth);
        return observed(a, "BOAT_DISEMBARK", () -> service.disembark(a));
    }

    @PostMapping("/recall")
    ResponseEntity<Object> recall(Authentication auth) {
        UUID a = account(auth);
        return observed(a, "BOAT_RECALL", () -> service.recall(a));
    }

    /** 실패 · 중복 요청을 관리자 기록에 남긴다 (요청 트랜잭션이 끝난 뒤 · 기록 실패는 무시) */
    private ResponseEntity<Object> observed(UUID account, String action, Supplier<BoatService.Outcome> call) {
        BoatService.Outcome out;
        try {
            out = call.get();
        } catch (ApiProblem e) {
            quietly(() -> events.failed(account, action, e.code()));
            throw e;
        }
        if (out.duplicate()) quietly(() -> events.duplicate(account, action));
        return ResponseEntity.status(out.status()).body(out.body());
    }

    static void quietly(Runnable r) {
        try { r.run(); } catch (RuntimeException ignored) { /* 관측 기록 실패는 사용자 요청과 상관없음 */ }
    }
}
