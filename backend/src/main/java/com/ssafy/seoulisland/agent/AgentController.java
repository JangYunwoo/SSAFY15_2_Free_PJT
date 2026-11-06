package com.ssafy.seoulisland.agent;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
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
    private final HumanBehaviorAnalysis behavior;
    private final AdminGuard admins;

    public AgentController(AgentMind mind, HumanBehaviorAnalysis behavior, AdminGuard admins) {
        this.mind = mind;
        this.behavior = behavior;
        this.admins = admins;
    }

    public record ResultRequest(String result) {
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
        return mind.result(me.playerId(), id, req == null ? null : req.result());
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
