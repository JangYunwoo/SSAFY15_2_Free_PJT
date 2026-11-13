package com.ssafy.seoulisland.agent;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 운영 단계별 허가 상태 (docs/agents/ai-citizen-experience-home-production.md).
 *
 * <pre>
 * GET /api/v1/agent/ai-citizen/prod-run   이 계정의 허가 단계 · 실행 ID · 만료 · 사용 여부 · (판매) 이번 낚시 물고기 id · (구매) 승인 주택 · 최대 지출
 * </pre>
 * 읽기만 한다. 대상 계정이 아니거나 허가가 꺼져 있으면 {@code { enabled:false }}. 비밀 · 다른 계정 값 없음.
 */
@RestController
public class AgentAiCitizenProdRunController {

    private final AgentAiCitizenProdRun prodRun;
    private final AgentAccounts accounts;

    public AgentAiCitizenProdRunController(AgentAiCitizenProdRun prodRun, AgentAccounts accounts) {
        this.prodRun = prodRun;
        this.accounts = accounts;
    }

    @GetMapping("/api/v1/agent/ai-citizen/prod-run")
    public Map<String, Object> mine(@CurrentPlayer PlayerPrincipal me) {
        if (!accounts.isAgent(me.playerId())) return Map.of("enabled", false);
        return prodRun.statusFor(me.playerId());
    }
}
