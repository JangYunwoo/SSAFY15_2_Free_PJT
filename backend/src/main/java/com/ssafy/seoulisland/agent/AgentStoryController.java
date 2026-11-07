package com.ssafy.seoulisland.agent;

import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 메인스토리 에이전트 실행 API (로드맵 7단계).
 *
 * <pre>
 * GET  /api/v1/me/main-story/agent-plan            원장 증거로 판정한 지금 목표 · 대안 · 막힘 · 완료 목록      에이전트만
 * PUT  /api/v1/agent/story/execution               실행 제어 상태 (재시작 뒤 이어서)                         에이전트만
 * POST /api/v1/agent/story/events                  대화 → 행동 → 결과 묶음 (correlationId + eventType 멱등)  에이전트만
 * GET  /api/v1/admin/agents/{playerId}/story       막 · 목표 · 만날 주민 · 막힌 조건 · 최근 시도 · 다음 재시도  관리자
 * POST /api/v1/admin/agents/{playerId}/story/control { command: retry_once|pause|resume|recompute, reason }   관리자 (감사)
 * </pre>
 * 스토리를 완료시키는 API 는 없다. 완료는 원장 증거로만.
 */
@RestController
public class AgentStoryController {

    private final AgentStoryPlan story;
    private final AdminGuard admins;
    private final AdminAuditLog audit;

    public AgentStoryController(AgentStoryPlan story, AdminGuard admins, AdminAuditLog audit) {
        this.story = story;
        this.admins = admins;
        this.audit = audit;
    }

    @GetMapping("/api/v1/me/main-story/agent-plan")
    public Map<String, Object> plan(@CurrentPlayer PlayerPrincipal me) {
        return story.plan(me.playerId());
    }

    @PutMapping("/api/v1/agent/story/execution")
    public Map<String, Object> execution(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentStoryPlan.ExecutionRequest req) {
        return story.saveExecution(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/story/events")
    public Map<String, Object> events(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentStoryPlan.StoryEvents req) {
        return story.recordEvents(me.playerId(), req);
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/story")
    public Map<String, Object> admin(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        admins.require(me.accountId());
        return story.adminView(playerId);
    }

    @AdminWrite("AGENT_STORY_CONTROL")
    @PostMapping("/api/v1/admin/agents/{playerId}/story/control")
    public Map<String, Object> control(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
            @RequestBody AgentStoryPlan.ControlRequest req) {
        admins.require(me.accountId());
        String reason = req == null || req.reason() == null ? "" : req.reason().strip();
        if (reason.length() < 2 || reason.length() > 500) throw new ApiProblem(400, "INVALID_REASON", "사유는 2~500자입니다.");
        Map<String, Object> result = story.control(playerId, req);
        audit.record(me.playerId(), "AGENT_STORY_CONTROL", "PLAYER", playerId, reason, Map.of("command", req.command()));
        return result;
    }
}
