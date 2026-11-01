package com.ssafy.seoulisland.admin.campaign;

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
import org.springframework.web.bind.annotation.RestController;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestHeader;
import com.ssafy.seoulisland.admin.AdminIdempotency;

/**
 * 보상 캠페인 (F-5, admin-console.md §3 · §6).
 *
 * <pre>
 * GET  /api/v1/admin/reward-campaigns              최근 50개
 * POST /api/v1/admin/reward-campaigns              {title, mailBody?, amount, target(ALL_MEMBERS|ACTIVE_SINCE), days?, reason} → DRAFT
 * GET  /api/v1/admin/reward-campaigns/{id}
 * POST /api/v1/admin/reward-campaigns/{id}/preview  "N명 · 총 X냥" + 오늘 남은 예산 + confirmToken · expiresAt(10분) (명단은 아직 안 고정)
 * POST /api/v1/admin/reward-campaigns/{id}/run      {expectedCount, confirmToken} 명단 고정 → 지급. RUNNING 이면 토큰 없이 남은 사람 이어서
 *                                                   응답 progress {paid, skipped, pending, failed}
 * POST /api/v1/admin/reward-campaigns/{id}/cancel   {reason}
 * </pre>
 */
@RestController
public class CampaignController {

    private final AdminGuard admins;
    private final CampaignService campaigns;

    private final AdminIdempotency once;

    public CampaignController(AdminGuard admins, CampaignService campaigns,
            AdminIdempotency once) {
        this.once = once;
        this.admins = admins;
        this.campaigns = campaigns;
    }

    @GetMapping("/api/v1/admin/reward-campaigns")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return Map.of("campaigns", campaigns.list());
    }

    @AdminWrite("CAMPAIGN_CREATE")
    @PostMapping("/api/v1/admin/reward-campaigns")
    public ResponseEntity<?> create(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) CampaignService.Create body,
                                    @RequestHeader(value = "Idempotency-Key", required = false) String key,
                                    HttpServletRequest request) {
        admins.require(me.accountId());
        return once.once(me.playerId(), "ADMIN_CAMPAIGN_CREATE", key, AdminIdempotency.request(body), 200,
                () -> campaigns.create(me.playerId(), body, request.getRemoteAddr()));
    }

    @GetMapping("/api/v1/admin/reward-campaigns/{id}")
    public Map<String, Object> get(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        admins.require(me.accountId());
        return campaigns.view(id);
    }

    @AdminWrite(value = "CAMPAIGN_PREVIEW", audited = false)
    @PostMapping("/api/v1/admin/reward-campaigns/{id}/preview")
    public Map<String, Object> preview(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        admins.require(me.accountId());
        return campaigns.preview(me.playerId(), id);
    }

    @AdminWrite("CAMPAIGN_RUN")
    @PostMapping("/api/v1/admin/reward-campaigns/{id}/run")
    public Map<String, Object> run(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                   @RequestBody(required = false) CampaignService.Run body, HttpServletRequest request) {
        admins.require(me.accountId());
        return campaigns.run(me.playerId(), id, body, request.getRemoteAddr());
    }

    @AdminWrite("CAMPAIGN_CANCEL")
    @PostMapping("/api/v1/admin/reward-campaigns/{id}/cancel")
    public Map<String, Object> cancel(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                      @RequestBody(required = false) CampaignService.Cancel body, HttpServletRequest request) {
        admins.require(me.accountId());
        return campaigns.cancel(me.playerId(), id, body, request.getRemoteAddr());
    }
}
