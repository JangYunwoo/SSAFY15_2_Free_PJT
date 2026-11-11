package com.ssafy.seoulisland.agent;

import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * AI 에이전트 유저 API (설계 docs/designs/ai-agent-users.md 4단계).
 *
 * <pre>
 * POST /api/v1/agent/journal               { kind, activity, coins?, count?, summary }          → { id }      에이전트만
 * POST /api/v1/agent/decide                { candidates:[{id, about}], rulePick, ruleWhy, state?, persona? }
 *                                          → { id, pick, why, by: ai|rule }                                   에이전트만
 * POST /api/v1/agent/decisions/{id}/result { result }                                            → { id }      에이전트만
 * GET  /api/v1/admin/agents?limit=30       → { aiOnline, agents:[{ playerId, nickname, coins, decisions, journal, stats }] } 관리자만
 * </pre>
 */
@RestController
public class AgentController {

    private final AgentMind mind;
    private final AgentAccounts accounts;
    private final AgentRoster roster;
    private final HumanBehaviorAnalysis behavior;
    private final AdminGuard admins;
    private final AdminAuditLog audit;

    public AgentController(AgentMind mind, AgentAccounts accounts, AgentRoster roster, HumanBehaviorAnalysis behavior, AdminGuard admins,
            AdminAuditLog audit) {
        this.mind = mind;
        this.accounts = accounts;
        this.roster = roster;
        this.behavior = behavior;
        this.admins = admins;
        this.audit = audit;
    }

    public record ResultRequest(String result, String outcome, String failureCode, Map<String, Object> facts) {
    }

    public record CreateAgentRequest(String nickname, String gender, String personality, String reason) {
    }

    @PostMapping("/api/v1/agent/journal")
    public Map<String, Object> journal(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentMind.JournalRequest req) {
        return mind.journal(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/decide")
    public Map<String, Object> decide(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentMind.DecideRequest req) {
        return mind.decide(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/decisions/{id}/result")
    public Map<String, Object> result(@CurrentPlayer PlayerPrincipal me, @PathVariable long id, @RequestBody ResultRequest req) {
        return mind.result(me.playerId(), id, req == null ? null : req.result(), req == null ? null : req.outcome(),
                req == null ? null : req.failureCode(), req == null ? null : req.facts());
    }

    @PostMapping("/api/v1/agent/chat-reply")
    public Map<String, Object> chatReply(@CurrentPlayer PlayerPrincipal me,
            @RequestBody AgentMind.ChatReplyRequest req) {
        return mind.chatReply(me.playerId(), req);
    }

    @PostMapping("/api/v1/agent/dialogue")
    public Map<String, Object> dialogue(@CurrentPlayer PlayerPrincipal me,
            @RequestBody AgentMind.DialogueRequest req) {
        return mind.dialogue(me.playerId(), req);
    }

    @GetMapping("/api/v1/agent/control")
    public Map<String, Object> control(@CurrentPlayer PlayerPrincipal me) {
        return mind.consumeControl(me.playerId());
    }

    @GetMapping("/api/v1/agent/cards")
    public Map<String, Object> cards(@CurrentPlayer PlayerPrincipal me) {
        return Map.of("cards", accounts.cards(me.playerId()), "activeLogins", roster.runnerLogins());
    }

    @GetMapping("/api/v1/agent/required-activities")
    public Map<String, Object> requiredActivities(@CurrentPlayer PlayerPrincipal me) {
        return accounts.requiredActivities(me.playerId());
    }

    @AdminWrite("AGENT_CREATE")
    @PostMapping("/api/v1/admin/agents")
    public Map<String, Object> create(@CurrentPlayer PlayerPrincipal me, @RequestBody CreateAgentRequest req) {
        admins.require(me.accountId());
        String reason = req == null || req.reason() == null ? "" : req.reason().strip();
        if (reason.length() < 2 || reason.length() > 500) throw new com.ssafy.seoulisland.mvp.ApiProblem(400, "INVALID_REASON", "사유는 2~500자입니다.");
        Map<String, Object> result = accounts.createCard(req.nickname(), req.gender(), req.personality());
        audit.record(me.playerId(), "AGENT_CREATE", "AGENT_CARD", result.get("loginId"), reason, result);
        return result;
    }

    @AdminWrite("AGENT_CONTROL")
    @PostMapping("/api/v1/admin/agents/{playerId}/control")
    public Map<String, Object> control(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
            @RequestBody AgentMind.ControlRequest req) {
        admins.require(me.accountId());
        String reason = req == null || req.reason() == null ? "" : req.reason().strip();
        if (reason.length() < 2 || reason.length() > 500) throw new com.ssafy.seoulisland.mvp.ApiProblem(400, "INVALID_REASON", "사유는 2~500자입니다.");
        Map<String, Object> result = mind.setControl(playerId, req);
        audit.record(me.playerId(), "AGENT_CONTROL", "PLAYER", playerId, reason, result);
        return result;
    }

    @AdminWrite("AGENT_BULK_CONTROL")
    @PostMapping("/api/v1/admin/agents/control")
    public Map<String, Object> bulkControl(@CurrentPlayer PlayerPrincipal me,
            @RequestBody AgentMind.BulkControlRequest req) {
        admins.require(me.accountId());
        if (req == null) throw new com.ssafy.seoulisland.mvp.ApiProblem(400, "INVALID_REQUEST", "요청이 비어 있습니다.");
        String reason = reason(req.reason());
        Map<String, Object> result = mind.setControls(req.playerIds(), req.control());
        audit.record(me.playerId(), "AGENT_BULK_CONTROL", "AGENT_GROUP", null, reason, result);
        return result;
    }

    @AdminWrite("AGENT_NATURAL_COMMAND")
    @PostMapping("/api/v1/admin/agents/command")
    public Map<String, Object> command(@CurrentPlayer PlayerPrincipal me,
            @RequestBody AgentMind.CommandRequest req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        Map<String, Object> result = mind.command(req);
        audit.record(me.playerId(), "AGENT_NATURAL_COMMAND", "AGENT_GROUP", null, reason, result);
        return result;
    }

    @AdminWrite("AGENT_CHAT_FEEDBACK")
    @PostMapping("/api/v1/admin/agents/{playerId}/chat-feedback")
    public Map<String, Object> chatFeedback(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
            @RequestBody AgentMind.ChatFeedbackRequest req) {
        admins.require(me.accountId());
        String reason = reason(req == null ? null : req.reason());
        Map<String, Object> result = mind.chatFeedback(playerId, me.playerId(), req);
        audit.record(me.playerId(), "AGENT_CHAT_FEEDBACK", "PLAYER", playerId, reason, result);
        return result;
    }

    private static String reason(String value) {
        String reason = value == null ? "" : value.strip();
        if (reason.length() < 2 || reason.length() > 500)
            throw new com.ssafy.seoulisland.mvp.ApiProblem(400, "INVALID_REASON", "사유는 2~500자입니다.");
        return reason;
    }

    @GetMapping("/api/v1/admin/agents")
    public Map<String, Object> overview(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "30") int limit) {
        admins.require(me.accountId());
        return mind.overview(limit);
    }

    @GetMapping("/api/v1/admin/agents/metrics")
    public Map<String, Object> metrics(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "24") int hours) {
        admins.require(me.accountId());
        return mind.metrics(hours);
    }

    @GetMapping("/api/v1/admin/agents/human-patterns")
    public Map<String, Object> humanPatterns(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "30") int days) {
        admins.require(me.accountId());
        return behavior.analyze(days);
    }
}
