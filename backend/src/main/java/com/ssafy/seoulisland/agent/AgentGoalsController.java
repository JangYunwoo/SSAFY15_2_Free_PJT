package com.ssafy.seoulisland.agent;

import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 목표 관리자 API (로드맵 6단계).
 *
 * <pre>
 * GET  /api/v1/agent/goals                       원장으로 판정한 목표 나무 + 판정에 쓴 사실         에이전트만
 * PUT  /api/v1/agent/goals  { goals:[…] }        바뀐 가지만 넣거나 고침 (끝난 목표는 그대로)      에이전트만
 * POST /api/v1/agent/goals/{id}/failures         { code, detail?, action? } 원인 구조화 기록        에이전트만
 * POST /api/v1/agent/goals/{id}/unblock          막힘 풀기                                         에이전트만
 * GET  /api/v1/admin/agents/{playerId}/goals     목표 나무 + 최근 실패                              관리자
 * </pre>
 */
@RestController
public class AgentGoalsController {

    private final AgentGoals goals;
    private final AdminGuard admins;

    public AgentGoalsController(AgentGoals goals, AdminGuard admins) {
        this.goals = goals;
        this.admins = admins;
    }

    @GetMapping("/api/v1/agent/goals")
    public Map<String, Object> goals(@CurrentPlayer PlayerPrincipal me) {
        return goals.goals(me.playerId());
    }

    @PutMapping("/api/v1/agent/goals")
    public Map<String, Object> upsert(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentGoals.GoalTree req) {
        return goals.upsert(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/goals/{goalId}/failures")
    public Map<String, Object> fail(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID goalId,
            @RequestBody AgentGoals.FailureRequest req) {
        return goals.fail(me.playerId(), goalId, req);
    }

    @PostMapping("/api/v1/agent/goals/{goalId}/unblock")
    public Map<String, Object> unblock(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID goalId) {
        return goals.unblock(me.playerId(), goalId);
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/goals")
    public Map<String, Object> admin(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        admins.require(me.accountId());
        Map<String, Object> out = new java.util.LinkedHashMap<>(goals.adminGoals(playerId));
        out.put("failures", goals.failures(playerId, 20));
        return out;
    }
}
