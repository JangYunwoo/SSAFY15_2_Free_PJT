package com.ssafy.seoulisland.admin.content;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.property.AgentHomeDemolitionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 에이전트 배치형 단독주택 일괄 철거 · 보상 ({@link AgentHomeDemolitionService}, 2026-11-13 일회성).
 *
 * <pre>
 * POST /api/v1/admin/agent-home-demolitions               {reason} 대상 확정 + 예상 금액 (돈 · 집은 아직 그대로)
 * GET  /api/v1/admin/agent-home-demolitions/{runId}       보고 (건수 · 환급 · 대출 정산 · 집마다)
 * POST /api/v1/admin/agent-home-demolitions/{runId}/execute  {reason} 실행 · 재실행 (PENDING 만)
 * </pre>
 */
@RestController
public class AdminAgentHomeDemolitionController {
    private final AdminGuard admins;
    private final AgentHomeDemolitionService demolitions;
    private final AdminAuditLog audit;

    public AdminAgentHomeDemolitionController(AdminGuard admins, AgentHomeDemolitionService demolitions, AdminAuditLog audit) {
        this.admins = admins; this.demolitions = demolitions; this.audit = audit;
    }

    record Reason(String reason) {}

    private static String reason(Reason body) {
        if (body == null || body.reason() == null || body.reason().isBlank() || body.reason().length() > 200)
            throw new ApiProblem(400, "INVALID_REQUEST", "사유를 1~200자로 적어 주세요.");
        return body.reason().strip();
    }

    @AdminWrite("AGENT_HOME_DEMOLITION_CREATE")
    @PostMapping("/api/v1/admin/agent-home-demolitions")
    public Map<String, Object> create(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) Reason body, HttpServletRequest request) {
        admins.require(me.accountId());
        String reason = reason(body);
        Map<String, Object> out = demolitions.create(me.playerId(), reason);
        audit.record(new AdminAuditLog.Entry(me.playerId(), "AGENT_HOME_DEMOLITION_CREATE", "DEMOLITION_RUN", (String) out.get("runId"), reason,
                Map.of("targets", out.get("targets")), null, request.getRemoteAddr()));
        return out;
    }

    @GetMapping("/api/v1/admin/agent-home-demolitions/{runId}")
    public Map<String, Object> report(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID runId) {
        admins.require(me.accountId());
        return demolitions.report(runId, true);
    }

    @AdminWrite("AGENT_HOME_DEMOLITION_EXECUTE")
    @PostMapping("/api/v1/admin/agent-home-demolitions/{runId}/execute")
    public Map<String, Object> execute(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID runId, @RequestBody(required = false) Reason body, HttpServletRequest request) {
        admins.require(me.accountId());
        String reason = reason(body);
        Map<String, Object> out = demolitions.execute(runId);
        audit.record(new AdminAuditLog.Entry(me.playerId(), "AGENT_HOME_DEMOLITION_EXECUTE", "DEMOLITION_RUN", runId.toString(), reason,
                Map.of("counts", out.get("counts"), "totalCashRefund", out.get("totalCashRefund"), "totalDebtSettled", out.get("totalDebtSettled")), null, request.getRemoteAddr()));
        return out;
    }
}
