package com.ssafy.seoulisland.admin.content;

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
 * 배치형 단독주택 철거 ({@link AdminHomeSiteService}).
 *
 * <pre>
 * GET  /api/v1/admin/home-sites?playerId&q                  섬에 놓인 집 (최근 50)
 * POST /api/v1/admin/home-sites/{propertyId}/remove         {reason, message?, banHours?} 섬에서 내림 (주인은 집을 그대로 가짐 · 메일)
 * POST /api/v1/admin/home-sites/bans/{playerId}/lift        {reason} 놓기 금지 풀기
 * </pre>
 */
@RestController
public class AdminHomeSiteController {

    private final AdminGuard admins;
    private final AdminHomeSiteService homes;

    public AdminHomeSiteController(AdminGuard admins, AdminHomeSiteService homes) {
        this.admins = admins;
        this.homes = homes;
    }

    record Reason(String reason) {}

    @GetMapping("/api/v1/admin/home-sites")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) UUID playerId,
                                    @RequestParam(required = false) String q) {
        admins.require(me.accountId());
        return Map.of("homes", homes.list(playerId, q));
    }

    @AdminWrite("HOME_SITE_REMOVE")
    @PostMapping("/api/v1/admin/home-sites/{propertyId}/remove")
    public Map<String, Object> remove(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID propertyId,
                                      @RequestBody(required = false) AdminHomeSiteService.Remove body, HttpServletRequest request) {
        admins.require(me.accountId());
        return homes.remove(me.playerId(), propertyId, body, request.getRemoteAddr());
    }

    @AdminWrite("HOME_SITE_BAN_LIFT")
    @PostMapping("/api/v1/admin/home-sites/bans/{playerId}/lift")
    public Map<String, Object> lift(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId,
                                    @RequestBody(required = false) Reason body, HttpServletRequest request) {
        admins.require(me.accountId());
        return homes.lift(me.playerId(), playerId, body == null ? null : body.reason(), request.getRemoteAddr());
    }
}
