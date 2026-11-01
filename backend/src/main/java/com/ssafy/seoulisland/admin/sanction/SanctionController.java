package com.ssafy.seoulisland.admin.sanction;

import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 제재 (ADMIN · ACTIVE 만, 쓰기는 CSRF · 감사 로그).
 *
 * <pre>
 * GET  /api/v1/admin/players/{id}/sanctions   이력
 * POST /api/v1/admin/players/{id}/sanctions   {type: WARNING|CHAT_MUTE|GAME_BAN, durationMinutes?, reason, publicReason?, reportId?}
 * POST /api/v1/admin/sanctions/{id}/revoke    {reason}
 * </pre>
 */
@RestController
public class SanctionController {

    private final AdminGuard admins;
    private final SanctionService sanctions;

    public SanctionController(AdminGuard admins, SanctionService sanctions) {
        this.admins = admins;
        this.sanctions = sanctions;
    }

    @GetMapping("/api/v1/admin/players/{id}/sanctions")
    public Map<String, Object> history(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        admins.require(me.accountId());
        return Map.of("sanctions", sanctions.history(id));
    }

    @AdminWrite("SANCTION_ISSUE")
    @PostMapping("/api/v1/admin/players/{id}/sanctions")
    public Map<String, Object> issue(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                     @RequestBody SanctionService.Issue body) {
        admins.require(me.accountId());
        return sanctions.issue(me.playerId(), id, body);
    }

    public record Revoke(String reason) {}

    @AdminWrite("SANCTION_REVOKE")
    @PostMapping("/api/v1/admin/sanctions/{id}/revoke")
    public Map<String, Object> revoke(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody Revoke body) {
        admins.require(me.accountId());
        return sanctions.revoke(me.playerId(), id, body == null ? null : body.reason());
    }
}
