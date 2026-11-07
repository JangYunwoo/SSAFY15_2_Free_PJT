package com.ssafy.seoulisland.agent;

import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * AI 에이전트 자동 생성기 API (로드맵 12단계). 초안만 만든다 — 저장은 관리자 검토 뒤 POST /api/v1/admin/agents/full.
 *
 * <pre>
 * POST /api/v1/admin/agents/generate   { mode: all|partial|similar, count?, base?, regenerate?, seed?, useAi? } → { drafts:[{ card, by, reason, expected, issues }], saved:false }
 * GET  /api/v1/admin/agents/{playerId}/alignment   성향 비율과 최근 7일 행동 비율의 일치도
 * GET  /api/v1/admin/agent-options              카드 선택 목록 (목표 종류 …)
 * </pre>
 */
@RestController
public class AgentGeneratorController {

    private final AgentGenerator generator;
    private final AdminGuard admins;
    private final AdminAuditLog audit;

    public AgentGeneratorController(AgentGenerator generator, AdminGuard admins, AdminAuditLog audit) {
        this.generator = generator;
        this.admins = admins;
        this.audit = audit;
    }

    @AdminWrite("AGENT_GENERATE")
    @PostMapping("/api/v1/admin/agents/generate")
    public Map<String, Object> generate(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentGenerator.GenerateRequest req) {
        admins.require(me.accountId());
        Map<String, Object> result = generator.generate(me.playerId(), req);
        audit.record(me.playerId(), "AGENT_GENERATE", "AGENT_DRAFT", null, "에이전트 초안 생성 (저장 안 함)",
                Map.of("mode", req == null || req.mode() == null ? "all" : req.mode(), "count", ((java.util.List<?>) result.get("drafts")).size()));
        return result;
    }

    @GetMapping("/api/v1/admin/agent-options")
    public Map<String, Object> options(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return AgentOptions.all();
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/alignment")
    public Map<String, Object> alignment(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        admins.require(me.accountId());
        return generator.alignment(playerId);
    }
}
