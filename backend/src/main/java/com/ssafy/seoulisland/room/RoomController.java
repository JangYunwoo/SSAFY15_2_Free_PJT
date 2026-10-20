package com.ssafy.seoulisland.room;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 멀티플레이 게임방 (docs/mvp.md MVP 8). 경기 입력·상태는 WebSocket {@code /ws/v1/rooms/{roomId}}.
 *
 * <p>점수·순위·보상을 받는 API 는 없다. 시작도 클라이언트가 정하지 않고 전원 준비 뒤 서버가 정한다.
 */
@RestController
@RequestMapping("/api/v1")
public class RoomController {

    private final RoomService rooms;

    public RoomController(RoomService rooms) {
        this.rooms = rooms;
    }

    record CreateRoom(String name, Integer maxPlayers) {
    }

    record Ready(Boolean ready) {
    }

    @GetMapping("/rooms")
    Map<String, List<Map<String, Object>>> list() {
        return Map.of("items", rooms.list());
    }

    @PostMapping("/rooms")
    ResponseEntity<Map<String, Object>> create(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) CreateRoom body) {
        CreateRoom req = body == null ? new CreateRoom(null, null) : body;
        return ResponseEntity.status(201).body(rooms.create(me.playerId(), me.nickname(), req.name(), req.maxPlayers()));
    }

    @GetMapping("/rooms/{roomId}")
    Map<String, Object> get(@PathVariable UUID roomId) {
        return rooms.get(roomId);
    }

    /** 내가 들어가 있는 진행 중인 방. 새로고침·재로그인 뒤 다시 들어갈 때 */
    @GetMapping("/me/room")
    ResponseEntity<Map<String, Object>> mine(@CurrentPlayer PlayerPrincipal me) {
        Map<String, Object> room = rooms.mine(me.playerId());
        return room == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(room);
    }

    @PostMapping("/rooms/{roomId}/join")
    Map<String, Object> join(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID roomId) {
        return rooms.join(roomId, me.playerId(), me.nickname());
    }

    @PostMapping("/rooms/{roomId}/leave")
    Map<String, Object> leave(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID roomId) {
        return rooms.leave(roomId, me.playerId());
    }

    @PostMapping("/rooms/{roomId}/ready")
    Map<String, Object> ready(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID roomId, @RequestBody(required = false) Ready body) {
        boolean ready = body == null || body.ready() == null || body.ready();
        return rooms.ready(roomId, me.playerId(), ready);
    }
}
