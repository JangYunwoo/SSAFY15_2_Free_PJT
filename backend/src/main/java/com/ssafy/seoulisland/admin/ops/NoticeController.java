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
import com.ssafy.seoulisland.admin.AdminIdempotency;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestHeader;

/**
 * 공지 · 점검 (관리자) + 공개 상태.
 *
 * <pre>
 * GET  /api/v1/status                              (로그인 불필요) 점검 · 배너
 * GET  /api/v1/admin/announcements                 최근 공지
 * POST /api/v1/admin/announcements                 {kind: TOAST|BANNER, title, body, startsAt?, endsAt?} (Idempotency-Key 필수)
 * POST /api/v1/admin/announcements/{id}/cancel    {reason} (2~500자, 이미 내렸으면 200 changed:false)
 * GET  /api/v1/admin/maintenance                   최근 점검
 * POST /api/v1/admin/maintenance                   {startsAt?, endsAt, message, autoEnd?} 예약 (startsAt 없으면 바로, autoEnd 기본 true)
 * POST /api/v1/admin/maintenance/{id}/extend       {endsAt, reason} 예상 종료 늦추기 (지금 · 기존 뒤, 24시간 이내)
 * POST /api/v1/admin/maintenance/{id}/end          점검 끝 {reason} (2~500자, 이미 끝났으면 200 changed:false)
 * </pre>
 */
@RestController
public class NoticeController {

    private final AdminGuard admins;
    private final NoticeService notices;
    private final AdminIdempotency once;

    public NoticeController(AdminGuard admins, NoticeService notices, AdminIdempotency once) {
        this.admins = admins;
        this.once = once;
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
    public ResponseEntity<?> announce(@CurrentPlayer PlayerPrincipal me, @RequestBody NoticeService.NewAnnouncement body,
                                      @RequestHeader(value = "Idempotency-Key", required = false) String key) {
        admins.require(me.accountId());
        return once.once(me.playerId(), "ADMIN_ANNOUNCE", key, AdminIdempotency.request(body), 200,
                () -> notices.announce(me.playerId(), body));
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

    @AdminWrite("MAINTENANCE_EXTEND")
    @PostMapping("/api/v1/admin/maintenance/{id}/extend")
    public Map<String, Object> extend(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                      @RequestBody(required = false) NoticeService.Extend body) {
        admins.require(me.accountId());
        return notices.extendMaintenance(me.playerId(), id, body);
    }

    @AdminWrite("MAINTENANCE_END")
    @PostMapping("/api/v1/admin/maintenance/{id}/end")
    public Map<String, Object> end(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                   @RequestBody(required = false) NoticeService.Reason body) {
        admins.require(me.accountId());
        return notices.endMaintenance(me.playerId(), id, body);
    }
}
