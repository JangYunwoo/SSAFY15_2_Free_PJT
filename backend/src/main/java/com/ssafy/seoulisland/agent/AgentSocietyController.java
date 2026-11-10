package com.ssafy.seoulisland.agent;

import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 다중 에이전트 사회 · 경제 API (로드맵 8단계).
 *
 * <pre>
 * POST /api/v1/agent/relations/interactions  { otherName, kind: together|chat|compete|gift|promise, outcome? } → 그 상대와의 관계
 * GET  /api/v1/agent/relations                 친구 · 단골 · 라이벌 · 팀
 * GET  /api/v1/agent/economy/budget            오늘 · 이번 주 수입 · 지출 · 큰 구매와 남은 한도
 * GET  /api/v1/admin/agents/{playerId}/relations                                                         관리자
 * </pre>
 */
@RestController
public class AgentSocietyController {

    private final AgentSociety society;
    private final AdminGuard admins;

    public AgentSocietyController(AgentSociety society, AdminGuard admins) {
        this.society = society;
        this.admins = admins;
    }

    @PostMapping("/api/v1/agent/relations/interactions")
    public Map<String, Object> interact(@CurrentPlayer PlayerPrincipal me, @RequestBody AgentSociety.Interaction req) {
        return society.interact(me.playerId(), req);
    }

    @GetMapping("/api/v1/agent/relations")
    public Map<String, Object> relations(@CurrentPlayer PlayerPrincipal me) {
        return society.myRelations(me.playerId());
    }

    @GetMapping("/api/v1/agent/economy/budget")
    public Map<String, Object> budget(@CurrentPlayer PlayerPrincipal me) {
        return society.budget(me.playerId());
    }

    @GetMapping("/api/v1/admin/agents/{playerId}/relations")
    public Map<String, Object> admin(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId) {
        admins.require(me.accountId());
        return society.relations(playerId);
    }
}
