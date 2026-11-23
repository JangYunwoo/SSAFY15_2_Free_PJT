package com.ssafy.seoulisland.racing.league;

import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 레이싱 리그 멀티 방 (5단계, 회원 · CSRF). 진행은 WebSocket /ws/racing/{roomId}.
 *
 * <pre>
 * GET  /api/v1/racing/rooms?tier=        대기 중인 방 목록
 * GET  /api/v1/racing/rooms/me           참가 중인 방 (없으면 204)
 * GET  /api/v1/racing/rooms/{id}/drawn/{playerId}  같은 방 참가자의 그린 차 몸통 { id, revision, mesh, look }
 * GET  /api/v1/racing/rooms/{id}/asset/{playerId}  같은 방 참가자의 선택한 GLB 차량 { id, glbUrl, appearance }
 * POST /api/v1/racing/rooms              { kind: RANKED|ARCADE, name?, tier?(아케이드), mapId?(아케이드), laps?, capacity, aiFill?, carId, carKey, stats }
 *                                        랭크방 티어 = 내 랭크 티어 · 맵 · 3랩은 서버
 * POST /api/v1/racing/rooms/{id}/join    { carId, carKey, stats } — 랭크방은 같은 티어만 (409 RACING_ROOM_CONFLICT)
 * POST /api/v1/racing/rooms/join         { code, carId, carKey, stats } — 방 코드로
 * POST /api/v1/racing/rooms/{id}/leave
 * </pre>
 */
@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.RACING)
@RestController
@RequestMapping("/api/v1/racing/rooms")
public class RacingRoomController {
    private final RacingRoomService service;

    public RacingRoomController(RacingRoomService service) {
        this.service = service;
    }

    @GetMapping
    Object rooms(@RequestParam(required = false) String tier) {
        return Map.of("items", service.list(tier));
    }

    @GetMapping("/me")
    ResponseEntity<?> me(@CurrentPlayer PlayerPrincipal me) {
        Object r = service.me(me.playerId());
        return r == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(r);
    }

    @PostMapping
    Object create(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) Map<String, Object> body) {
        return service.create(me, body);
    }

    @PostMapping("/join")
    Object joinByCode(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) Map<String, Object> body) {
        return service.joinByCode(me, body == null ? null : String.valueOf(body.get("code")), body);
    }

    @PostMapping("/{id}/join")
    Object join(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody(required = false) Map<String, Object> body) {
        return service.join(me, id, body);
    }

    /** 대기실 AI 주민 부르기 (방장): 후보 목록 · 고른 주민 앉히기 */
    @GetMapping("/{id}/agents")
    Object agents(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        return Map.of("items", service.agents(me.playerId(), id));
    }

    @PostMapping("/{id}/agents")
    Object inviteAgents(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody(required = false) Map<String, Object> body) {
        return service.inviteAgents(me.playerId(), id, body);
    }

    /** 같은 방 참가자의 그린 차 몸통 (레이스 화면에 그 사람 차를 그릴 때) */
    @GetMapping("/{id}/drawn/{playerId}")
    Object drawnBody(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @PathVariable UUID playerId) {
        return service.drawnBody(me.playerId(), id, playerId);
    }

    /** Same-room participant's selected AI vehicle, with a short-lived GLB URL. */
    @GetMapping("/{id}/asset/{playerId}")
    Object assetBody(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @PathVariable UUID playerId) {
        return service.assetBody(me.playerId(), id, playerId);
    }

    @PostMapping("/{id}/leave")
    Object leave(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        service.leave(me.playerId(), id);
        return Map.of("ok", true);
    }
}
