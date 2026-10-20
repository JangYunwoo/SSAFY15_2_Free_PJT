package com.ssafy.seoulisland.analytics;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.analytics.AnalyticsDtos.ClientEventRequest;
import com.ssafy.seoulisland.analytics.AnalyticsDtos.ClientEventResponse;
import com.ssafy.seoulisland.analytics.AnalyticsDtos.FunnelReport;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;

import jakarta.validation.Valid;

/**
 * 베타 분석 API.
 *
 * <pre>
 * POST /api/v1/analytics/events                       -> 202 브라우저 이벤트 (운전 시작)
 * GET  /api/v1/admin/analytics/funnel?from=&amp;to=       -> 200 퍼널·단계·실패 집계 (ADMIN)
 * </pre>
 *
 * <p>관리자 여부는 거래소 관리자 API 와 같이 요청마다 DB 의 계정 역할로 본다. 로그인 뒤
 * 역할을 바꿔도 바로 반영되고, 해제된 관리자는 세션이 남아 있어도 볼 수 없다.
 *
 * <p>브라우저 이벤트는 조작될 수 있다고 본다. 그래서
 * <ul>
 *   <li>받는 이름을 허용 목록으로 제한한다 (지금은 {@code vehicle_drive_started} 하나).</li>
 *   <li>사용자는 세션에서, 작업 id 는 <b>내가 가진 자산</b>에서 서버가 찾는다.
 *       남의 차나 기본 차를 보내면 기록하지 않는다.</li>
 *   <li>처리 시간은 서버가 저장 시각부터 잰다. 차마다 첫 운전 한 번만 남겨 반복 전송으로
 *       전환율을 부풀릴 수 없다.</li>
 * </ul>
 * 기록 실패는 응답을 실패로 만들지 않는다. 게임은 이 응답을 기다리지도 않는다.
 */
@RestController
public class AnalyticsController {

    private static final String VEHICLE_JOB_SQL = """
            SELECT ga.generation_job_id
              FROM generated_assets ga
              JOIN owned_assets oa ON oa.id = ga.owned_asset_id
             WHERE oa.id = ? AND oa.owner_player_id = ? AND oa.asset_type = 'VEHICLE'
            """;

    private static final String ACTIVE_ADMIN_SQL =
            "SELECT EXISTS(SELECT 1 FROM accounts WHERE id = ? AND role = 'ADMIN' AND status = 'ACTIVE')";

    private final AnalyticsRecorder analytics;
    private final AnalyticsReportService reports;
    private final JdbcTemplate jdbc;

    public AnalyticsController(AnalyticsRecorder analytics, AnalyticsReportService reports, JdbcTemplate jdbc) {
        this.analytics = analytics;
        this.reports = reports;
        this.jdbc = jdbc;
    }

    @PostMapping("/api/v1/analytics/events")
    public ResponseEntity<ClientEventResponse> clientEvent(
            @CurrentPlayer PlayerPrincipal me,
            @Valid @RequestBody ClientEventRequest request) {
        if (AnalyticsEventName.fromWire(request.eventName()) != AnalyticsEventName.VEHICLE_DRIVE_STARTED) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "받지 않는 이벤트입니다.",
                    "allowed", List.of(AnalyticsEventName.VEHICLE_DRIVE_STARTED.wireName()));
        }
        boolean recorded = false;
        UUID jobId = ownedVehicleJob(me.playerId(), request.vehicleAssetId());
        if (jobId != null) {
            recorded = analytics.driveStarted(me.playerId(), jobId, request.eventId());
        }
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(new ClientEventResponse(recorded));
    }

    @GetMapping("/api/v1/admin/analytics/funnel")
    public ResponseEntity<FunnelReport> funnel(
            @CurrentPlayer PlayerPrincipal me,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to) {
        if (!Boolean.TRUE.equals(jdbc.queryForObject(ACTIVE_ADMIN_SQL, Boolean.class, me.accountId()))) {
            throw ApiV1Exception.of(ErrorCode.NOT_OWNER, "관리자 권한이 필요합니다.");
        }
        return ResponseEntity.ok(reports.report(from, to));
    }

    /** 내 차이고 AI 로 만든 차일 때만 작업 id. 조회 실패도 기록하지 않음으로 처리한다. */
    private UUID ownedVehicleJob(UUID playerId, UUID assetId) {
        try {
            List<UUID> found = jdbc.query(VEHICLE_JOB_SQL,
                    (rs, i) -> rs.getObject(1, UUID.class), assetId, playerId);
            return found.isEmpty() ? null : found.get(0);
        } catch (RuntimeException e) {
            return null;
        }
    }
}
