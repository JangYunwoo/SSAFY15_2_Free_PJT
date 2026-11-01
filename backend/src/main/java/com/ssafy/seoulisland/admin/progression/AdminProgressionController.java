package com.ssafy.seoulisland.admin.progression;

import com.ssafy.seoulisland.admin.AdminIdempotency;
import com.ssafy.seoulisland.admin.AdminWrite;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 공통 성장 관리자 API (3번 작업 7단계). 모두 관리자만.
 *
 * <pre>
 * GET  /api/v1/admin/progression/overview?days=7              콘텐츠별 지급량 · p50 · p90 · 시간당 · 0 이유 · 이탈률 · 중복 차단 · Lv50 도달 시간
 * GET  /api/v1/admin/progression/fast?hours=24&amp;minXp=600      빠른 성장 후보
 * GET  /api/v1/admin/progression/seasons                       시즌 정산 상태 · 보상 줄 수 · 지난 시즌 참가자
 * GET  /api/v1/admin/progression/seasons/failed                지급 실패 보상 줄
 * POST /api/v1/admin/progression/seasons/failed/retry {reason} 실패 줄 다시 지급
 * POST /api/v1/admin/progression/seasons/force-end {expectedSeasonId, reason}    지금 시즌 강제 종료 + 정산 (id 다르면 409 STALE_VERSION)
 * GET  /api/v1/admin/progression/players/{id}/ledger?limit=100 주민 경험치 원장
 * POST /api/v1/admin/progression/players/{id}/adjust {gameId, delta, reason}  경험치 직접 조정 (Idempotency-Key 필수 · 감사 기록)
 * </pre>
 */
@RestController
@RequestMapping("/api/v1/admin/progression")
public class AdminProgressionController {
    private final AdminGuard admins;
    private final AdminProgressionService service;
    private final ProgressionBackfill backfill;
    private final AdminIdempotency once;

    public AdminProgressionController(AdminGuard admins, AdminProgressionService service, ProgressionBackfill backfill,
                                      AdminIdempotency once) {
        this.admins = admins;
        this.once = once;
        this.service = service;
        this.backfill = backfill;
    }

    public record Reason(String reason) {
    }

    /** 시즌 강제 종료: 화면이 본 ACTIVE 시즌 id 를 같이 보낸다 (다르면 409 STALE_VERSION, 9번 2-c) */
    public record ForceEnd(Integer expectedSeasonId, String reason) {
    }

    public record Backfill(String source, Boolean dryRun, String reason) {
    }

    /** 기존 사용자 이전 (8단계): POST /backfill {source: BATTLE|KART_ROOM, dryRun(기본 true), reason} */
    @AdminWrite("GAME_XP_BACKFILL")
    @PostMapping("/backfill")
    Map<String, Object> backfill(@CurrentPlayer PlayerPrincipal me, @RequestBody Backfill body) {
        admins.require(me.accountId());
        return backfill.run(me.playerId(), body.source(), body.dryRun() == null || body.dryRun(), body.reason());
    }

    public record Adjust(String gameId, int delta, String reason) {
    }

    @GetMapping("/overview")
    Map<String, Object> overview(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "7") int days) {
        admins.require(me.accountId());
        return service.overview(days);
    }

    @GetMapping("/fast")
    Map<String, Object> fast(@CurrentPlayer PlayerPrincipal me, @RequestParam(defaultValue = "24") int hours,
            @RequestParam(defaultValue = "600") int minXp) {
        admins.require(me.accountId());
        return Map.of("items", service.fastLevelers(hours, minXp));
    }

    @GetMapping("/seasons")
    Map<String, Object> seasons(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return service.seasons();
    }

    @GetMapping("/seasons/failed")
    Map<String, Object> failed(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        List<Map<String, Object>> items = service.failedRewards();
        return Map.of("items", items);
    }

    @AdminWrite("SEASON_REWARD_RETRY")
    @PostMapping("/seasons/failed/retry")
    Map<String, Object> retry(@CurrentPlayer PlayerPrincipal me, @RequestBody Reason body) {
        admins.require(me.accountId());
        return service.retryFailed(me.playerId(), body.reason());
    }

    @AdminWrite("SEASON_FORCE_END")
    @PostMapping("/seasons/force-end")
    Map<String, Object> forceEnd(@CurrentPlayer PlayerPrincipal me, @RequestBody ForceEnd body) {
        admins.require(me.accountId());
        Map<String, Object> ended = service.forceEnd(me.playerId(), body == null ? null : body.expectedSeasonId(),
                body == null ? null : body.reason());
        int settled = service.rolloverNow();
        return Map.of("ended", ended, "settled", settled);
    }

    @GetMapping("/players/{playerId}/ledger")
    Map<String, Object> ledger(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId, @RequestParam(defaultValue = "100") int limit) {
        admins.require(me.accountId());
        return service.ledger(playerId, limit);
    }

    @AdminWrite("GAME_XP_ADJUST")
    @PostMapping("/players/{playerId}/adjust")
    ResponseEntity<?> adjust(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID playerId, @RequestBody Adjust body,
                             @RequestHeader(value = "Idempotency-Key", required = false) String key) {
        admins.require(me.accountId());
        return once.once(me.playerId(), "ADMIN_XP_ADJUST", key, AdminIdempotency.request(playerId, body), 200,
                () -> service.adjust(me.playerId(), playerId, body.gameId(), body.delta(), body.reason()));
    }
}
