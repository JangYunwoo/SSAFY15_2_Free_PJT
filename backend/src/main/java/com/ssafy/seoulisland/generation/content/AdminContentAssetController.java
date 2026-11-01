package com.ssafy.seoulisland.generation.content;

import com.ssafy.seoulisland.admin.AdminWrite;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.RequestHeader;
import com.ssafy.seoulisland.admin.AdminIdempotency;

/**
 * 운영자 미리 만들기 · 승인 (8번 2단계 — 물고기 프로필). 모두 {@link AdminGuard} 를 거친다.
 *
 * <pre>
 * POST /api/v1/admin/generation/fish-jobs                    {speciesCode, sourceFileId, sourceKind, prompt, ...} → 202
 * GET  /api/v1/admin/generation/content-assets?profile&status&contentKey
 * GET  /api/v1/admin/generation/content-assets/{id}          2D · 3D 비교 (미리보기 주소 10분)
 * POST /api/v1/admin/generation/content-assets/{id}/approve  {reason}
 * POST /api/v1/admin/generation/content-assets/{id}/reject   {reason}
 * POST /api/v1/admin/generation/content-assets/{id}/disable  {reason}  승인본 끄기 (도감은 기본 모양)
 * POST /api/v1/admin/generation/content-assets/{id}/enable   {reason}
 * </pre>
 */
@RestController
public class AdminContentAssetController {

    private final AdminGuard admins;
    private final ContentAssetService assets;

    private final AdminIdempotency once;

    public AdminContentAssetController(AdminGuard admins, ContentAssetService assets,
            AdminIdempotency once) {
        this.once = once;
        this.admins = admins;
        this.assets = assets;
    }

    @AdminWrite("GENERATION_CONTENT_CREATE")
    @PostMapping("/api/v1/admin/generation/fish-jobs")
    public ResponseEntity<?> createFish(@CurrentPlayer PlayerPrincipal me,
            @RequestBody ContentAssetService.CreateFishJob body,
            @RequestHeader(value = "Idempotency-Key", required = false) String key, HttpServletRequest request) {
        admins.require(me.accountId());
        return once.once(me.playerId(), "ADMIN_FISH_JOB_CREATE", key, AdminIdempotency.request(body), 202,
                () -> assets.createFishJob(me.playerId(), body, request.getRemoteAddr()));
    }

    @GetMapping("/api/v1/admin/generation/content-assets")
    public Map<String, Object> list(@CurrentPlayer PlayerPrincipal me,
            @RequestParam(required = false) String profile, @RequestParam(required = false) String status,
            @RequestParam(required = false) String contentKey) {
        admins.require(me.accountId());
        return Map.of("assets", assets.list(profile, status, contentKey));
    }

    @GetMapping("/api/v1/admin/generation/content-assets/{id}")
    public Map<String, Object> detail(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        admins.require(me.accountId());
        return assets.detail(id);
    }

    @AdminWrite("GENERATION_CONTENT_APPROVE")
    @PostMapping("/api/v1/admin/generation/content-assets/{id}/approve")
    public Map<String, Object> approve(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
            @RequestBody(required = false) ContentAssetService.Review body, HttpServletRequest request) {
        admins.require(me.accountId());
        return assets.approve(me.playerId(), id, body, request.getRemoteAddr());
    }

    @AdminWrite("GENERATION_CONTENT_DISABLE")
    @PostMapping("/api/v1/admin/generation/content-assets/{id}/disable")
    public Map<String, Object> disable(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
            @RequestBody(required = false) ContentAssetService.Review body, HttpServletRequest request) {
        admins.require(me.accountId());
        return assets.setDisabled(me.playerId(), id, true, body, request.getRemoteAddr());
    }

    @AdminWrite("GENERATION_CONTENT_ENABLE")
    @PostMapping("/api/v1/admin/generation/content-assets/{id}/enable")
    public Map<String, Object> enable(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
            @RequestBody(required = false) ContentAssetService.Review body, HttpServletRequest request) {
        admins.require(me.accountId());
        return assets.setDisabled(me.playerId(), id, false, body, request.getRemoteAddr());
    }

    @AdminWrite("GENERATION_CONTENT_REJECT")
    @PostMapping("/api/v1/admin/generation/content-assets/{id}/reject")
    public Map<String, Object> reject(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
            @RequestBody(required = false) ContentAssetService.Review body, HttpServletRequest request) {
        admins.require(me.accountId());
        return assets.reject(me.playerId(), id, body, request.getRemoteAddr());
    }
}
