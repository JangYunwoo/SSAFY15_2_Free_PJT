package com.ssafy.seoulisland.generation.admin;

import com.ssafy.seoulisland.admin.AdminWrite;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import org.springframework.format.annotation.DateTimeFormat;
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

/**
 * 관리자 — 생성 작업 (모든 프로필 · 8번 3단계). 모두 {@link AdminGuard}, 변경은 사유 필수 + 감사 로그.
 *
 * <pre>
 * GET  /api/v1/admin/generation/jobs?player&profile&status&from&to&limit   검색 (player = id 또는 닉네임 일부, status = ACTIVE 가능)
 * GET  /api/v1/admin/generation/jobs/{id}                                  상세 (입력 · 검사 보고서 · 감사)
 * POST /api/v1/admin/generation/jobs/{id}/retry     {reason}               FAILED · TIMEOUT · CANCELLED → QUEUED
 * POST /api/v1/admin/generation/jobs/{id}/cancel    {reason}               대기 중이면 즉시, 실행 중이면 취소 요청
 * POST /api/v1/admin/generation/assets/{assetId}/disable {reason}          게임에서 바로 기본 모양으로
 * POST /api/v1/admin/generation/assets/{assetId}/enable  {reason}
 * GET  /api/v1/admin/generation/metrics?hours=24                           프로필별 지표 (8번 5단계)
 * </pre>
 */
@RestController
public class AdminGenerationController {

    private final AdminGuard admins;
    private final AdminGenerationService service;
    private final GenerationMetricsService metrics;

    public AdminGenerationController(AdminGuard admins, AdminGenerationService service,
            GenerationMetricsService metrics) {
        this.admins = admins;
        this.service = service;
        this.metrics = metrics;
    }

    /** 프로필별 생성 시간 평균 · p95, 실패율 · 재시도율, 지금 대기열, GPU 대기열 상한 제안 (8번 5단계) */
    @GetMapping("/api/v1/admin/generation/metrics")
    public Map<String, Object> metrics(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) Integer hours) {
        admins.require(me.accountId());
        return metrics.metrics(hours, Instant.now());
    }

    @GetMapping("/api/v1/admin/generation/jobs")
    public Map<String, Object> search(@CurrentPlayer PlayerPrincipal me,
            @RequestParam(required = false) String player, @RequestParam(required = false) String profile,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to,
            @RequestParam(required = false) Integer limit) {
        admins.require(me.accountId());
        return Map.of("jobs", service.search(new AdminGenerationService.Search(player, profile, status, from, to, limit)));
    }

    @GetMapping("/api/v1/admin/generation/jobs/{id}")
    public Map<String, Object> detail(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        admins.require(me.accountId());
        return service.detail(id);
    }

    @AdminWrite("GENERATION_JOB_RETRY")
    @PostMapping("/api/v1/admin/generation/jobs/{id}/retry")
    public Map<String, Object> retry(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
            @RequestBody(required = false) AdminGenerationService.Reason body, HttpServletRequest request) {
        admins.require(me.accountId());
        return service.retry(me.playerId(), id, body, request.getRemoteAddr());
    }

    @AdminWrite("GENERATION_JOB_CANCEL")
    @PostMapping("/api/v1/admin/generation/jobs/{id}/cancel")
    public Map<String, Object> cancel(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
            @RequestBody(required = false) AdminGenerationService.Reason body, HttpServletRequest request) {
        admins.require(me.accountId());
        return service.cancel(me.playerId(), id, body, request.getRemoteAddr());
    }

    @AdminWrite("GENERATED_ASSET_DISABLE")
    @PostMapping("/api/v1/admin/generation/assets/{assetId}/disable")
    public Map<String, Object> disable(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID assetId,
            @RequestBody(required = false) AdminGenerationService.Reason body, HttpServletRequest request) {
        admins.require(me.accountId());
        return service.setAssetDisabled(me.playerId(), assetId, true, body, request.getRemoteAddr());
    }

    @AdminWrite("GENERATED_ASSET_ENABLE")
    @PostMapping("/api/v1/admin/generation/assets/{assetId}/enable")
    public Map<String, Object> enable(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID assetId,
            @RequestBody(required = false) AdminGenerationService.Reason body, HttpServletRequest request) {
        admins.require(me.accountId());
        return service.setAssetDisabled(me.playerId(), assetId, false, body, request.getRemoteAddr());
    }
}
