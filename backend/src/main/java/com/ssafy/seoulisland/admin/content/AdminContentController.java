package com.ssafy.seoulisland.admin.content;

import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.kart.KartTracks;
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
 * 빠진 탭 (F-7): 그린 차 숨기기 · 레이스 시즌 목록.
 *
 * <pre>
 * GET  /api/v1/admin/drawn-vehicles?playerId&q&hidden   그린 차 (최신 50, 원본 그림 5분 주소)
 * POST /api/v1/admin/drawn-vehicles/{id}/hide          {reason, message?} 다른 주민 화면에서 숨김 (주인에게 메일)
 * POST /api/v1/admin/drawn-vehicles/{id}/unhide        {reason}
 * GET  /api/v1/admin/race-seasons                      시즌 목록 + 고를 수 있는 트랙
 * </pre>
 */
@RestController
public class AdminContentController {

    private final AdminGuard admins;
    private final AdminContentService content;

    public AdminContentController(AdminGuard admins, AdminContentService content) {
        this.admins = admins;
        this.content = content;
    }

    @GetMapping("/api/v1/admin/drawn-vehicles")
    public Map<String, Object> drawn(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) UUID playerId,
                                     @RequestParam(required = false) String q, @RequestParam(defaultValue = "false") boolean hidden) {
        admins.require(me.accountId());
        return Map.of("vehicles", content.drawnVehicles(playerId, q, hidden));
    }

    @AdminWrite("DRAWN_VEHICLE_HIDE")
    @PostMapping("/api/v1/admin/drawn-vehicles/{id}/hide")
    public Map<String, Object> hide(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                    @RequestBody(required = false) AdminContentService.Hide body, HttpServletRequest request) {
        admins.require(me.accountId());
        return content.setHidden(me.playerId(), id, true, body, request.getRemoteAddr());
    }

    @AdminWrite("DRAWN_VEHICLE_UNHIDE")
    @PostMapping("/api/v1/admin/drawn-vehicles/{id}/unhide")
    public Map<String, Object> unhide(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                      @RequestBody(required = false) AdminContentService.Hide body, HttpServletRequest request) {
        admins.require(me.accountId());
        return content.setHidden(me.playerId(), id, false, body, request.getRemoteAddr());
    }

    @GetMapping("/api/v1/admin/race-seasons")
    public Map<String, Object> seasons(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return Map.of("seasons", content.raceSeasons(), "tracks", KartTracks.all().values().stream()
                .map(t -> Map.of("id", t.id(), "name", t.name())).toList());
    }
}
