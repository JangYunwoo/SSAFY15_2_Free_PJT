package com.ssafy.seoulisland.admin.ops;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 공지 · 점검 (관리자) + 공개 상태.
 *
 * <pre>
 * GET  /api/v1/status                              (로그인 불필요) 점검 · 배너
 * GET  /api/v1/admin/announcements                 최근 공지
 * POST /api/v1/admin/announcements                 {kind: TOAST|BANNER, title, body, startsAt?, endsAt?}
 * POST /api/v1/admin/announcements/{id}/cancel    {reason} (2~500자)
 * GET  /api/v1/admin/maintenance                   최근 점검
 * POST /api/v1/admin/maintenance                   {startsAt?, endsAt, message} 예약 (startsAt 없으면 바로)
 * POST /api/v1/admin/maintenance/{id}/end          점검 끝 {reason} (2~500자)
 * </pre>
 */
@RestController
public class NoticeController {

    private final AdminGuard admins;
    private final NoticeService notices;

    public NoticeController(AdminGuard admins, NoticeService notices) {
        this.admins = admins;
        this.notices = notices;
    }

    @GetMapping("/api/v1/status")
    public Map<String, Object> status() {
        Map<String, Object> m = new HashMap<>();
        m.put("maintenance", notices.publicMaintenance());
        m.put("banner", notices.currentBanner());
        return m;
    }

    @GetMapping("/api/v1/admin/announcements")
    public Map<String, Object> announcements(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return Map.of("announcements", notices.announcements());
    }

    @AdminWrite("ANNOUNCE")
    @PostMapping("/api/v1/admin/announcements")
    public Map<String, Object> announce(@CurrentPlayer PlayerPrincipal me, @RequestBody NoticeService.NewAnnouncement body) {
        admins.require(me.accountId());
        return notices.announce(me.playerId(), body);
    }

    @AdminWrite("ANNOUNCE_CANCEL")
    @PostMapping("/api/v1/admin/announcements/{id}/cancel")
    public Map<String, Object> cancel(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                      @RequestBody(required = false) NoticeService.Reason body) {
        admins.require(me.accountId());
        return notices.cancel(me.playerId(), id, body);
    }

    @GetMapping("/api/v1/admin/maintenance")
    public Map<String, Object> maintenances(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return Map.of("maintenance", notices.maintenances());
    }

    @AdminWrite("MAINTENANCE_SCHEDULE")
    @PostMapping("/api/v1/admin/maintenance")
    public Map<String, Object> schedule(@CurrentPlayer PlayerPrincipal me, @RequestBody NoticeService.NewMaintenance body) {
        admins.require(me.accountId());
        return notices.scheduleMaintenance(me.playerId(), body);
    }

    @AdminWrite("MAINTENANCE_END")
    @PostMapping("/api/v1/admin/maintenance/{id}/end")
    public Map<String, Object> end(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                   @RequestBody(required = false) NoticeService.Reason body) {
        admins.require(me.accountId());
        return notices.endMaintenance(me.playerId(), id, body);
    }
}
