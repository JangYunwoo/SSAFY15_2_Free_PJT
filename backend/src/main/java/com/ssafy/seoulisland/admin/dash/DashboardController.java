package com.ssafy.seoulisland.admin.dash;

import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 대시보드 · 하루 숫자 (F-6).
 *
 * <pre>
 * GET  /api/v1/admin/dashboard                      실시간 + 오늘 + 최근 7일 + 동접 24시간 + 인기 + 서버
 * GET  /api/v1/admin/metrics/daily?from&to          daily_metrics (한국 날짜, 최대 366일)
 * POST /api/v1/admin/metrics/daily/rebuild          {from, to, reason} 지난 날 다시 계산 (어제까지, 최대 90일)
 * </pre>
 */
@RestController
public class DashboardController {

    private final AdminGuard admins;
    private final DashboardService dashboard;
    private final DailyMetricsService metrics;
    private final AdminAuditLog audit;

    public DashboardController(AdminGuard admins, DashboardService dashboard, DailyMetricsService metrics, AdminAuditLog audit) {
        this.admins = admins;
        this.dashboard = dashboard;
        this.metrics = metrics;
        this.audit = audit;
    }

    @GetMapping("/api/v1/admin/dashboard")
    public Map<String, Object> dashboard(@CurrentPlayer PlayerPrincipal me) {
        admins.require(me.accountId());
        return dashboard.dashboard();
    }

    @GetMapping("/api/v1/admin/metrics/daily")
    public Map<String, Object> daily(@CurrentPlayer PlayerPrincipal me, @RequestParam(required = false) LocalDate from,
                                     @RequestParam(required = false) LocalDate to) {
        admins.require(me.accountId());
        LocalDate end = to == null ? metrics.today().minusDays(1) : to;
        LocalDate start = from == null ? end.minusDays(29) : from;
        if (start.isAfter(end) || ChronoUnit.DAYS.between(start, end) > 366) {
            throw new ApiProblem(400, "INVALID_RANGE", "기간은 366일 안으로 골라 주세요.");
        }
        return Map.of("from", start.toString(), "to", end.toString(), "days", metrics.range(start, end));
    }

    public record Rebuild(LocalDate from, LocalDate to, String reason) {}

    @AdminWrite("METRICS_REBUILD")
    @PostMapping("/api/v1/admin/metrics/daily/rebuild")
    @Transactional
    public Map<String, Object> rebuild(@CurrentPlayer PlayerPrincipal me, @RequestBody(required = false) Rebuild body) {
        admins.require(me.accountId());
        LocalDate yesterday = metrics.today().minusDays(1);
        if (body == null || body.from() == null) {
            throw new ApiProblem(400, "INVALID_REQUEST", "from · reason 을 넣어 주세요.");
        }
        String reason = AdminReason.require(body.reason());
        LocalDate to = body.to() == null || body.to().isAfter(yesterday) ? yesterday : body.to();
        if (body.from().isAfter(to) || ChronoUnit.DAYS.between(body.from(), to) >= DailyMetricsService.BACKFILL_DAYS) {
            throw new ApiProblem(400, "INVALID_RANGE", "어제까지, 90일 안으로 골라 주세요.");
        }
        int n = 0;
        for (LocalDate d = body.from(); !d.isAfter(to); d = d.plusDays(1)) {
            metrics.rebuild(d);
            n++;
        }
        audit.record(me.playerId(), "METRICS_REBUILD", "DAILY_METRICS", body.from() + ".." + to, reason,
                Map.of("days", n));
        return Map.of("from", body.from().toString(), "to", to.toString(), "days", n);
    }
}
