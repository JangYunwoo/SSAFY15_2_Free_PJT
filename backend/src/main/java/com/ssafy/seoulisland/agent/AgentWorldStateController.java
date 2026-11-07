package com.ssafy.seoulisland.agent;

import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 통합 세계 상태 · 이벤트 API (로드맵 2단계).
 *
 * <pre>
 * GET  /api/v1/agent/world-state                 원장 사실 + 실행기 상태 + 최근 이벤트          에이전트만
 * POST /api/v1/agent/events   { events:[…] }     이벤트 공통 형식, eventId 멱등                 에이전트만
 * GET  /api/v1/agent/events?limit=50             최근 이벤트                                    에이전트만
 * GET  /api/v1/agent/runtime-state               마지막 확정 상태 (재시작 복원)                  에이전트만
 * PUT  /api/v1/agent/runtime-state { version, state }  더 새 version 만 저장                    에이전트만
 * GET  /api/v1/admin/agents/{playerId}/world-state                                              관리자
 * </pre>
 */
@RestController
public class AgentWorldStateController {

    private final AgentWorldState world;
    private final AdminGuard admins;

    public AgentWorldStateController(AgentWorldState world, AdminGuard admins) {
        this.world = world;
        this.admins = admins;
    }

    @GetMapping("/api/v1/agent/world-state")
    public Map<String, Object> worldState(@CurrentPlayer PlayerPrincipal me) {
        return world.worldState(me.playerId());
    }

    @PostMapping("/api/v1/agent/events")
    public Map<String, Object> events(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentWorldState.EventBatch req) {
        return world.record(me.playerId(), req);
    }

    @GetMapping("/api/v1/agent/events")
    public Map<String, Object> recent(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "50") int limit) {
        world.myRuntime(me.playerId()); // 에이전트 확인
        return Map.of("events", world.recentEvents(me.playerId(), limit));
    }

    @GetMapping("/api/v1/agent/runtime-state")
    public Map<String, Object> runtime(@CurrentPlayer PlayerPrincipal me) {
        return world.myRuntime(me.playerId());
    }

    @PutMapping("/api/v1/agent/runtime-state")
    public Map<String, Object> saveRuntime(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentWorldState.RuntimeRequest req) {
        return world.saveRuntime(me.playerId(), req);
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/world-state")
    public Map<String, Object> adminWorldState(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        admins.require(me.accountId());
        return world.adminWorldState(playerId);
    }
}
