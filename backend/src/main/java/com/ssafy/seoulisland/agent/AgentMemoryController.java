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
 * 기억 API (로드맵 5단계).
 *
 * <pre>
 * POST   /api/v1/agent/memories          { kind, origin, subject, counterpartName?, content, facts?, importance?, sourceEventId? }
 * POST   /api/v1/agent/memories/recall   { query, counterpartName?, kinds?, limit? } → { memories, facts, procedures?, verifiedEvents? }
 * GET    /api/v1/admin/agents/{playerId}/memories?limit=50                               관리자
 * DELETE /api/v1/admin/agents/{playerId}/memories/{memoryId}?reason=                     관리자 (감사)
 * DELETE /api/v1/admin/agents/{playerId}/memories?counterpartId=&reason=                 관리자 (특정 상대에 대한 기억 전부)
 * </pre>
 */
@RestController
public class AgentMemoryController {

    private final AgentMemory memory;
    private final AdminGuard admins;
    private final AdminAuditLog audit;

    public AgentMemoryController(AgentMemory memory, AdminGuard admins, AdminAuditLog audit) {
        this.memory = memory;
        this.admins = admins;
        this.audit = audit;
    }

    @PostMapping("/api/v1/agent/memories")
    public Map<String, Object> remember(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentMemory.MemoryRequest req) {
        return memory.remember(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/memories/recall")
    public Map<String, Object> recall(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentMemory.RecallRequest req) {
        return memory.recall(me.playerId(), req);
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/memories")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
            @RequestParam(defaultValue = "50") int limit) {
        admins.require(me.accountId());
        return memory.list(playerId, limit);
    }

    @AdminWrite("AGENT_MEMORY_DELETE")
    @DeleteMapping("/api/v1/admin/agents/{playerId}/memories/{memoryId}")
    public Map<String, Object> forget(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId, @PathVariable long memoryId,
            @RequestParam String reason) {
        admins.require(me.accountId());
        String why = reason(reason);
        Map<String, Object> result = memory.forget(playerId, memoryId);
        audit.record(me.playerId(), "AGENT_MEMORY_DELETE", "AGENT_MEMORY", memoryId, why, Map.of("agent", playerId));
        return result;
    }

    @AdminWrite("AGENT_MEMORY_FORGET_PERSON")
    @DeleteMapping("/api/v1/admin/agents/{playerId}/memories")
    public Map<String, Object> forgetCounterpart(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
            @RequestParam UUID counterpartId, @RequestParam String reason) {
        admins.require(me.accountId());
        String why = reason(reason);
        Map<String, Object> result = memory.forgetCounterpart(playerId, counterpartId);
        audit.record(me.playerId(), "AGENT_MEMORY_FORGET_PERSON", "PLAYER", playerId, why, result);
        return result;
    }

    private static String reason(String value) {
        String reason = value == null ? "" : value.strip();
        if (reason.length() < 2 || reason.length() > 500) throw new ApiProblem(400, "INVALID_REASON", "사유는 2~500자입니다.");
        return reason;
    }
}
