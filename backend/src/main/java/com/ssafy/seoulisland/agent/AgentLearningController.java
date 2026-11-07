package com.ssafy.seoulisland.agent;

import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 제한된 경험 학습 API (로드맵 9단계).
 *
 * <pre>
 * POST   /api/v1/agent/learning/observations  { observations:[{ key, value, weight?, partnerName? }] }   에이전트만
 * GET    /api/v1/agent/learning                배운 값                                                  에이전트만
 * GET    /api/v1/admin/agents/{playerId}/learning                                                       관리자
 * DELETE /api/v1/admin/agents/{playerId}/learning?namespace=&reason=   잘못 배운 값 지우기 (감사)       관리자
 * </pre>
 */
@RestController
public class AgentLearningController {

    private final AgentLearning learning;
    private final AdminGuard admins;
    private final AdminAuditLog audit;

    public AgentLearningController(AgentLearning learning, AdminGuard admins, AdminAuditLog audit) {
        this.learning = learning;
        this.admins = admins;
        this.audit = audit;
    }

    @PostMapping("/api/v1/agent/learning/observations")
    public Map<String, Object> observe(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentLearning.Observations req) {
        return learning.observe(me.playerId(), req);
    }

    @GetMapping("/api/v1/agent/learning")
    public Map<String, Object> mine(@CurrentPlayer PlayerPrincipal me) {
        return learning.myParams(me.playerId());
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/learning")
    public Map<String, Object> admin(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        admins.require(me.accountId());
        return learning.params(playerId);
    }

    @AdminWrite("AGENT_LEARNING_RESET")
    @DeleteMapping("/api/v1/admin/agents/{playerId}/learning")
    public Map<String, Object> reset(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
            @RequestParam(required = false) String namespace, @RequestParam String reason) {
        admins.require(me.accountId());
        String why = reason == null ? "" : reason.strip();
        if (why.length() < 2 || why.length() > 500) throw new ApiProblem(400, "INVALID_REASON", "사유는 2~500자입니다.");
        Map<String, Object> result = learning.reset(playerId, namespace);
        audit.record(me.playerId(), "AGENT_LEARNING_RESET", "PLAYER", playerId, why, Map.of("namespace", String.valueOf(namespace)));
        return result;
    }
}
