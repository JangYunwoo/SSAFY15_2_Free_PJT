package com.ssafy.seoulisland.agent;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/** GET /api/v1/admin/agents/licenses — 에이전트별 면허 단계 · 실패 사유 · 재시도 수 · 합격 (작업지시 4번) */
@RestController
public class AgentLicensesController {

    private final AgentLicenses licenses;
    private final AdminGuard admins;

    public AgentLicensesController(AgentLicenses licenses, AdminGuard admins) {
        this.licenses = licenses;
        this.admins = admins;
    }

    @GetMapping("/api/v1/admin/agents/licenses")
    public Map<String, Object> licenses(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return licenses.view();
    }
}
