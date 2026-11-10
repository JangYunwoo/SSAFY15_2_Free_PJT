package com.ssafy.seoulisland.agent;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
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
 * 에이전트 평가기 API (로드맵 1단계).
 *
 * <pre>
 * POST /api/v1/agent/actions        행동 수명 보고 (멱등 키 actionKey)                  에이전트만
 * POST /api/v1/agent/heartbeat      1분마다 상태 · 진행 · 믿는 값                       에이전트만
 * GET  /api/v1/admin/agents/evaluation?hours=24                                        관리자
 * POST /api/v1/admin/agents/evaluation/snapshots { label, hours, reason }              관리자
 * GET  /api/v1/admin/agents/evaluation/snapshots                                       관리자
 * GET  /api/v1/admin/agents/evaluation/compare?from=&to=                               관리자
 * </pre>
 */
@RestController
public class AgentEvaluationController {

    private final AgentEvaluation evaluation;
    private final AdminGuard admins;
    private final AdminAuditLog audit;

    public AgentEvaluationController(AgentEvaluation evaluation, AdminGuard admins, AdminAuditLog audit) {
        this.evaluation = evaluation;
        this.admins = admins;
        this.audit = audit;
    }

    @PostMapping("/api/v1/agent/actions")
    public Map<String, Object> action(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentEvaluation.ActionReport req) {
        return evaluation.reportAction(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/heartbeat")
    public Map<String, Object> heartbeat(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentEvaluation.HeartbeatReport req) {
        return evaluation.heartbeat(me.playerId(), req);
    }

    @GetMapping("/api/v1/admin/agents/evaluation")
    public Map<String, Object> evaluate(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "24") int hours) {
        admins.require(me.accountId());
        return evaluation.evaluate(hours);
    }

    @AdminWrite("AGENT_EVAL_SNAPSHOT")
    @PostMapping("/api/v1/admin/agents/evaluation/snapshots")
    public Map<String, Object> snapshot(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentEvaluation.SnapshotRequest req) {
        admins.require(me.accountId());
        String reason = req == null || req.reason() == null ? "" : req.reason().strip();
        if (reason.length() < 2 || reason.length() > 500) throw new ApiProblem(400, "INVALID_REASON", "사유는 2~500자입니다.");
        Map<String, Object> result = evaluation.snapshot(me.playerId(), req);
        audit.record(me.playerId(), "AGENT_EVAL_SNAPSHOT", "AGENT_EVAL", result.get("id"), reason, result);
        return result;
    }

    @GetMapping("/api/v1/admin/agents/evaluation/snapshots")
    public Map<String, Object> snapshots(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "20") int limit) {
        admins.require(me.accountId());
        return evaluation.snapshots(limit);
    }

    @GetMapping("/api/v1/admin/agents/evaluation/compare")
    public Map<String, Object> compare(@CurrentPlayer PlayerPrincipal me, @RequestParam long from, @RequestParam long to) {
        admins.require(me.accountId());
        return evaluation.compare(from, to);
    }
}
