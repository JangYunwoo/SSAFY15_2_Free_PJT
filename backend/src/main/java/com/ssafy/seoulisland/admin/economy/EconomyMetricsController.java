package com.ssafy.seoulisland.admin.economy;

import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

/**
 * 관리자 경제 지표 (13번 8장). 읽기는 일 스냅샷 표만 본다. 관리자 계정은 지표에서 빠진다.
 *
 * <pre>
 * GET  /api/v1/admin/economy/flows?days=14&amp;source=     사유별 일별 생성 · 소각 · 순증, 수입원 합계, 생성/소각 7일 이동 비율
 * GET  /api/v1/admin/economy/distribution               잔액 · 순자산 분위 · 상위 몫 · 지니 · 통화량 30일
 * GET  /api/v1/admin/economy/purchase-times             첫 차 · 첫 집 · 사업 등록 · 프리미엄 아파트 활동 시간 · 일수 (2장 목표와 비교)
 * GET  /api/v1/admin/economy/anomalies?days=7&amp;rule=&amp;status=open&amp;limit=200   이상 거래 목록
 * POST /api/v1/admin/economy/anomalies/{id}/ack         {reason} 확인함 (감사 로그)
 * GET  /api/v1/admin/economy/ledger-check?limit=200     coin_balance ≠ Σ원장 계정
 * POST /api/v1/admin/economy/snapshots/rebuild          {day?, reason} 그 게임 하루 다시 계산 (오늘 포함 90일, 기본 어제)
 * </pre>
 * 쿼리 값은 {@link EconomyParams} 가 범위 · 목록으로 검사해 400 으로 막는다.
 */
@RestController
public class EconomyMetricsController {

    private final AdminGuard admins;
    private final EconomyMetricsService metrics;
    private final EconomySnapshotService snapshots;
    private final AdminAuditLog audit;

    public EconomyMetricsController(AdminGuard admins, EconomyMetricsService metrics, EconomySnapshotService snapshots,
                                    AdminAuditLog audit) {
        this.admins = admins;
        this.metrics = metrics;
        this.snapshots = snapshots;
        this.audit = audit;
    }

    @GetMapping("/api/v1/admin/economy/flows")
    public Map<String, Object> flows(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) String days,
                                     @RequestParam(required = false) String source) {
        admins.require(me.accountId());
        return metrics.flows(EconomyParams.days(days, 14), EconomyParams.source(source));
    }

    @GetMapping("/api/v1/admin/economy/distribution")
    public Map<String, Object> distribution(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return metrics.distribution();
    }

    @GetMapping("/api/v1/admin/economy/purchase-times")
    public Map<String, Object> purchaseTimes(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return metrics.purchaseTimes();
    }

    @GetMapping("/api/v1/admin/economy/anomalies")
    public Map<String, Object> anomalies(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) String days,
                                         @RequestParam(required = false) String rule,
                                         @RequestParam(required = false) String status,
                                         @RequestParam(required = false) String limit) {
        admins.require(me.accountId());
        return metrics.anomalies(snapshots.currentDay(), EconomyParams.days(days, 7), EconomyParams.rule(rule),
                EconomyParams.openOnly(status), EconomyParams.limit(limit, 200));
    }

    public record Ack(String reason) {
    }

    @AdminWrite("ECONOMY_ANOMALY_ACK")
    @PostMapping("/api/v1/admin/economy/anomalies/{id}/ack")
    public Map<String, Object> acknowledge(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id,
                                           @RequestBody(required = false) Ack body) {
        admins.require(me.accountId());
        String reason = AdminReason.require(body == null ? null : body.reason());
        Boolean changed = metrics.acknowledge(id, me.playerId(), reason);
        if (changed == null) {
            throw ApiV1Exception.notFound();
        }
        if (changed) {
            audit.record(me.playerId(), "ECONOMY_ANOMALY_ACK", "ECONOMY_ANOMALY", id, reason, Map.of());
        } else {
            AdminAuditLog.noChange();
        }
        return Map.of("id", id.toString(), "changed", changed);
    }

    @GetMapping("/api/v1/admin/economy/ledger-check")
    public Map<String, Object> ledgerCheck(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) String limit) {
        admins.require(me.accountId());
        return metrics.ledgerCheck(EconomyParams.limit(limit, 200));
    }

    public record Rebuild(LocalDate day, String reason) {
    }

    @AdminWrite("ECONOMY_SNAPSHOT_REBUILD")
    @PostMapping("/api/v1/admin/economy/snapshots/rebuild")
    public Map<String, Object> rebuild(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) Rebuild body) {
        admins.require(me.accountId());
        String reason = AdminReason.require(body == null ? null : body.reason());
        LocalDate day = body.day() == null ? snapshots.lastFinishedDay() : body.day();
        if (!snapshots.rebuildable(day)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "오늘 포함 최근 90일 안의 날만 다시 계산할 수 있어요.",
                    "field", "day");
        }
        Map<String, Object> r = snapshots.rebuild(day);
        audit.record(me.playerId(), "ECONOMY_SNAPSHOT_REBUILD", "ECONOMY_SNAPSHOT", day.toString(), reason, r);
        return r;
    }
}
