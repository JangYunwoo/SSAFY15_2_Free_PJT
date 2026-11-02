package com.ssafy.seoulisland.admin.report;

import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 관리자 신고함 (ADMIN · ACTIVE 만, 쓰기는 CSRF · 감사 로그).
 *
 * <pre>
 * GET  /api/v1/admin/player-reports?status=OPEN|RESOLVED|DISMISSED|ALL&reason=   대상별 묶음 + 상태별 수
 * GET  /api/v1/admin/player-reports/{id}                                         상세 (채팅 증거)
 * POST /api/v1/admin/player-reports/{id}/resolve  {action: WARNING|CHAT_MUTE|GAME_BAN|DISMISS, durationMinutes?, reason, publicReason?, group?}
 * </pre>
 * NPC 대사 신고는 기존 {@code GET /api/v1/admin/npc/reports} 를 신고함의 다른 탭에서 쓴다.
 */
@RestController
public class ReportAdminController {

    private final AdminGuard admins;
    private final ReportAdminService reports;
    private final com.ssafy.seoulisland.admin.AdminAuditLog audit;

    public ReportAdminController(AdminGuard admins, ReportAdminService reports, com.ssafy.seoulisland.admin.AdminAuditLog audit) {
        this.admins = admins;
        this.reports = reports;
        this.audit = audit;
    }

    @GetMapping("/api/v1/admin/player-reports")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me,
                                    @RequestParam(required = false) String status,
                                    @RequestParam(required = false) String reason) {
        admins.require(me.accountId());
        return reports.list(status, reason);
    }

    @AdminWrite(value = "REPORT_VIEW", read = true)
    @GetMapping("/api/v1/admin/player-reports/{id}")
    public Map<String, Object> detail(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        admins.require(me.accountId());
        Map<String, Object> detail = reports.detail(id);
        // 신고 증거(원문 · 문맥) 열람은 감사 로그에 남긴다
        audit.record(me.playerId(), "REPORT_VIEW", "PLAYER_REPORT", id, "신고 증거 열람", Map.of());
        return detail;
    }

    @AdminWrite("REPORT_RESOLVE")
    @PostMapping("/api/v1/admin/player-reports/{id}/resolve")
    public Map<String, Object> resolve(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                       @RequestBody(required = false) ReportAdminService.Resolve body, HttpServletRequest request) {
        admins.require(me.accountId());
        return reports.resolve(me.playerId(), id, body, request.getRemoteAddr());
    }
}
