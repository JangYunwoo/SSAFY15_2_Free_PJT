package com.ssafy.seoulisland.agent;

import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 판단 설명 API (2026-11-07). 관리자만.
 *
 * <pre>
 * GET /api/v1/admin/agents/{playerId}/explanations?limit=20&amp;before=  → { current, items[], next, keepDays, keepPerAgent, excludeReasons }
 * </pre>
 * 항목: 고른 행동 · 고른 방법 · 규칙/LLM · LLM 상태 · 목표 · 성격 · 후보별 점수와 곱한 값 · 빠진 후보와 이유 · 결과. 한 번에 최대 50개.
 */
@RestController
public class AgentDecisionExplanationsController {

    private final AgentDecisionExplanations explanations;
    private final AgentAccounts accounts;
    private final AdminGuard admins;

    public AgentDecisionExplanationsController(AgentDecisionExplanations explanations, AgentAccounts accounts, AdminGuard admins) {
        this.explanations = explanations;
        this.accounts = accounts;
        this.admins = admins;
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/explanations")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
            @RequestParam(defaultValue = "20") int limit, @RequestParam(required = false) Long before) {
        admins.require(me.accountId());
        AgentDecisionExplanations.requireFound(accounts.agentIdsAmong(java.util.List.of(playerId)).contains(playerId));
        return explanations.page(playerId, limit, before);
    }
}
