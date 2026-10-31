package com.ssafy.seoulisland.generation.admin;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.analytics.AnalyticsRecorder;
import com.ssafy.seoulisland.analytics.FailureCodes;
import com.ssafy.seoulisland.generation.GenerationJob;
import com.ssafy.seoulisland.generation.GenerationJobRepository;
import com.ssafy.seoulisland.generation.JobStatus;
import com.ssafy.seoulisland.generation.charge.GenerationChargeService;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/**
 * 관리자 — 모든 종류의 생성 작업 (8번 3단계).
 *
 * <p>검색(사용자 · 프로필 · 상태 · 기간), 실패 이유, 재시도, 취소, 생성 자산 끄기 · 켜기.
 * 모든 변경은 사유가 필수이고 같은 트랜잭션에서 {@code admin_actions} 에 남는다 (9번 관리자 규칙).
 * 종류는 프로필 코드로만 구분한다 — 차량 · 물고기 · 사진 분석 모두 같은 표, 같은 버튼이다.
 */
@Service
public class AdminGenerationService {

    /** 한 번에 보여 줄 최대 행 */
    static final int MAX_ROWS = 200;

    private static final Set<String> STATUSES = Set.of("QUEUED", "PREPROCESSING", "GENERATING", "STYLING",
            "OPTIMIZING", "VALIDATING", "SUCCEEDED", "FAILED", "TIMEOUT", "CANCELLED");
    private static final Set<JobStatus> RETRYABLE = Set.of(JobStatus.FAILED, JobStatus.TIMEOUT, JobStatus.CANCELLED);

    private final JdbcClient db;
    private final GenerationJobRepository jobs;
    private final GenerationChargeService billing;
    private final AnalyticsRecorder analytics;
    private final AdminAuditLog audit;

    public AdminGenerationService(JdbcClient db, GenerationJobRepository jobs, GenerationChargeService billing,
            AnalyticsRecorder analytics, AdminAuditLog audit) {
        this.db = db;
        this.jobs = jobs;
        this.billing = billing;
        this.analytics = analytics;
        this.audit = audit;
    }

    /** 검색 조건. 모두 선택. {@code player} 는 플레이어 id 또는 닉네임 일부. */
    public record Search(String player, String profile, String status, Instant from, Instant to, Integer limit) {
    }

    public record Reason(String reason) {
    }

    // --- 검색 --------------------------------------------------------------

    private static final String SELECT = """
            SELECT j.id, j.job_type, j.profile_code, j.status, j.progress_percent, j.error_code, j.error_message,
                   j.attempt_count, j.user_retry_count, j.cancel_requested_at, j.leased_by, j.lease_expires_at,
                   j.heartbeat_at, j.created_at, j.started_at, j.finished_at, j.model_name, j.model_version,
                   EXTRACT(EPOCH FROM (j.finished_at - j.created_at)) AS total_seconds,
                   p.id AS player_id, p.nickname,
                   ga.owned_asset_id, ga.disabled_at, ga.disabled_reason,
                   ca.id AS content_asset_id, ca.content_key, ca.status AS content_status
              FROM generation_jobs j
              JOIN players p ON p.id = j.requester_player_id
              LEFT JOIN generated_assets ga ON ga.generation_job_id = j.id
              LEFT JOIN generated_content_assets ca ON ca.generation_job_id = j.id
            """;

    @Transactional(readOnly = true)
    public List<Map<String, Object>> search(Search search) {
        StringBuilder sql = new StringBuilder(SELECT).append(" WHERE 1 = 1");
        List<Object> params = new ArrayList<>();
        if (search.player() != null && !search.player().isBlank()) {
            String player = search.player().trim();
            UUID playerId = uuidOrNull(player);
            if (playerId != null) {
                sql.append(" AND j.requester_player_id = ?");
                params.add(playerId);
            } else {
                sql.append(" AND p.nickname ILIKE ?");
                params.add("%" + player.replace("%", "\\%").replace("_", "\\_") + "%");
            }
        }
        if (search.profile() != null && !search.profile().isBlank()) {
            sql.append(" AND j.profile_code = ?");
            params.add(search.profile().trim().toUpperCase());
        }
        if (search.status() != null && !search.status().isBlank()) {
            String status = search.status().trim().toUpperCase();
            if ("ACTIVE".equals(status)) {
                sql.append(" AND j.status NOT IN ('SUCCEEDED', 'FAILED', 'TIMEOUT', 'CANCELLED')");
            } else {
                if (!STATUSES.contains(status)) {
                    throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "모르는 상태입니다.", "status", status);
                }
                sql.append(" AND j.status = ?");
                params.add(status);
            }
        }
        if (search.from() != null) {
            sql.append(" AND j.created_at >= ?");
            params.add(Timestamp.from(search.from()));
        }
        if (search.to() != null) {
            sql.append(" AND j.created_at < ?");
            params.add(Timestamp.from(search.to()));
        }
        int limit = search.limit() == null ? 50 : Math.max(1, Math.min(MAX_ROWS, search.limit()));
        sql.append(" ORDER BY j.created_at DESC, j.id DESC LIMIT ").append(limit);
        return db.sql(sql.toString()).params(params).query().listOfRows().stream().map(AdminGenerationService::row).toList();
    }

    /** 한 건 + 입력 · 검사 보고서 (실패 이유를 설명할 근거). */
    @Transactional(readOnly = true)
    public Map<String, Object> detail(UUID jobId) {
        Map<String, Object> row = db.sql(SELECT + " WHERE j.id = ?").param(jobId).query().listOfRows().stream()
                .findFirst().map(AdminGenerationService::row).orElseThrow(ApiV1Exception::notFound);
        Map<String, Object> out = new LinkedHashMap<>(row);
        out.put("inputs", db.sql("""
                SELECT i.view_role, f.id AS file_id, f.mime_type, f.size_bytes, f.purged_at IS NOT NULL AS purged
                  FROM generation_job_inputs i JOIN uploaded_files f ON f.id = i.uploaded_file_id
                 WHERE i.generation_job_id = ? ORDER BY i.view_role
                """).param(jobId).query().listOfRows());
        out.put("artifact", db.sql("""
                SELECT validation_status, validation_report_json::text AS report, polygon_count, file_size_bytes
                  FROM generation_artifacts WHERE generation_job_id = ?
                """).param(jobId).query().listOfRows().stream().findFirst().orElse(null));
        out.put("audit", db.sql("""
                SELECT a.action, a.reason, a.created_at, p.nickname AS admin
                  FROM admin_actions a LEFT JOIN players p ON p.id = a.admin_player_id
                 WHERE a.target_type = 'GENERATION_JOB' AND a.target_id = ? ORDER BY a.created_at DESC LIMIT 20
                """).param(jobId.toString()).query().listOfRows());
        return out;
    }

    // --- 재시도 · 취소 --------------------------------------------------------

    /**
     * 끝난 작업(FAILED · TIMEOUT · CANCELLED)을 다시 대기열로.
     *
     * <p>운영자 판단이라 냥을 다시 받지 않고 사용자 재생성 횟수도 쓰지 않는다. 같은 사람의 다른 작업이 진행 중이면
     * (1인 1건) 409 로 막는다.
     */
    @Transactional
    public Map<String, Object> retry(UUID adminPlayerId, UUID jobId, Reason reason, String requestIp) {
        String why = reason(reason);
        GenerationJob job = jobs.findByIdForUpdate(jobId).orElseThrow(ApiV1Exception::notFound);
        if (!RETRYABLE.contains(job.getStatus())) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "실패 · 시간 초과 · 취소로 끝난 작업만 다시 돌릴 수 있습니다.", "status", job.getStatus().name());
        }
        JobStatus before = job.getStatus();
        String beforeError = job.getErrorCode();
        job.requeueByOperator(Instant.now());
        try {
            jobs.flush();
        } catch (DataIntegrityViolationException e) {
            throw ApiV1Exception.detailed(ErrorCode.GENERATION_LIMIT_EXCEEDED,
                    "이 사용자의 다른 생성 작업이 진행 중입니다. 끝난 뒤 다시 돌려 주세요.", "jobId", jobId);
        }
        db.sql("""
                UPDATE generated_content_assets SET status = 'GENERATING', updated_at = now()
                 WHERE generation_job_id = ? AND status IN ('GENERATING', 'FAILED')
                """).param(jobId).update();
        audit.record(new AdminAuditLog.Entry(adminPlayerId, "GENERATION_JOB_RETRY", "GENERATION_JOB", jobId.toString(),
                why, Map.of("from", before.name(), "errorCode", beforeError == null ? "" : beforeError,
                        "profile", String.valueOf(job.getProfileCode())), null, requestIp));
        return Map.of("jobId", jobId, "status", job.getStatus().name());
    }

    /**
     * 취소. 대기 중이면 바로 CANCELLED + 비용 환불, 실행 중이면 취소 요청만 적는다
     * (worker 가 다음 heartbeat 에서 보고 멈추고, 임대 회수가 끝낸다 — 사용자 취소와 같은 경로).
     */
    @Transactional
    public Map<String, Object> cancel(UUID adminPlayerId, UUID jobId, Reason reason, String requestIp) {
        String why = reason(reason);
        GenerationJob job = jobs.findByIdForUpdate(jobId).orElseThrow(ApiV1Exception::notFound);
        if (job.isTerminal()) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "이미 끝난 작업은 취소할 수 없습니다.", "status", job.getStatus().name());
        }
        JobStatus before = job.getStatus();
        Instant now = Instant.now();
        boolean immediate = before == JobStatus.QUEUED;
        if (immediate) {
            job.cancel(now);
            analytics.generationFailed(job, FailureCodes.CANCELLED);
            billing.settle(job);
        } else {
            job.requestCancel(now);
        }
        audit.record(new AdminAuditLog.Entry(adminPlayerId, "GENERATION_JOB_CANCEL", "GENERATION_JOB", jobId.toString(),
                why, Map.of("from", before.name(), "immediate", immediate,
                        "profile", String.valueOf(job.getProfileCode())), null, requestIp));
        return Map.of("jobId", jobId, "status", job.getStatus().name(), "cancelRequested", job.cancelRequested());
    }

    // --- 자산 끄기 ------------------------------------------------------------

    /**
     * 생성 자산 끄기 · 켜기. 꺼진 차는 섬 · 내 자산 · 활성 차 응답에서 GLB 가 빠져 게임이 기본 모양으로 그린다.
     * 소유권 · 계보는 그대로라 다시 켤 수 있다.
     */
    @Transactional
    public Map<String, Object> setAssetDisabled(UUID adminPlayerId, UUID ownedAssetId, boolean disable, Reason reason,
            String requestIp) {
        String why = reason(reason);
        Map<String, Object> asset = db.sql("""
                SELECT ga.owned_asset_id, ga.disabled_at, ga.generation_job_id, o.owner_player_id
                  FROM generated_assets ga JOIN owned_assets o ON o.id = ga.owned_asset_id
                 WHERE ga.owned_asset_id = ? FOR UPDATE OF ga
                """).param(ownedAssetId).query().listOfRows().stream().findFirst()
                .orElseThrow(ApiV1Exception::notFound);
        boolean wasDisabled = asset.get("disabled_at") != null;
        boolean changed = wasDisabled != disable;
        if (changed) {
            if (disable) {
                db.sql("""
                        UPDATE generated_assets SET disabled_at = now(), disabled_by = ?, disabled_reason = ?
                         WHERE owned_asset_id = ?
                        """).params(adminPlayerId, why.length() > 500 ? why.substring(0, 500) : why, ownedAssetId).update();
            } else {
                db.sql("""
                        UPDATE generated_assets SET disabled_at = NULL, disabled_by = NULL, disabled_reason = NULL
                         WHERE owned_asset_id = ?
                        """).param(ownedAssetId).update();
            }
            audit.record(new AdminAuditLog.Entry(adminPlayerId,
                    disable ? "GENERATED_ASSET_DISABLE" : "GENERATED_ASSET_ENABLE", "GENERATED_ASSET",
                    ownedAssetId.toString(), why,
                    Map.of("jobId", String.valueOf(asset.get("generation_job_id")),
                            "ownerPlayerId", String.valueOf(asset.get("owner_player_id"))), null, requestIp));
        }
        return Map.of("assetId", ownedAssetId, "disabled", disable, "changed", changed);
    }

    // --- 공통 --------------------------------------------------------------

    private static Map<String, Object> row(Map<String, Object> r) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("jobId", r.get("id"));
        out.put("jobType", r.get("job_type"));
        out.put("profile", r.get("profile_code"));
        out.put("status", r.get("status"));
        out.put("progressPercent", r.get("progress_percent"));
        out.put("errorCode", r.get("error_code"));
        out.put("errorMessage", r.get("error_message"));
        out.put("attemptCount", r.get("attempt_count"));
        out.put("userRetryCount", r.get("user_retry_count"));
        out.put("cancelRequested", r.get("cancel_requested_at") != null);
        out.put("leasedBy", r.get("leased_by"));
        out.put("leaseExpiresAt", r.get("lease_expires_at"));
        out.put("heartbeatAt", r.get("heartbeat_at"));
        out.put("createdAt", r.get("created_at"));
        out.put("startedAt", r.get("started_at"));
        out.put("finishedAt", r.get("finished_at"));
        out.put("totalSeconds", r.get("total_seconds"));
        out.put("modelName", r.get("model_name"));
        out.put("modelVersion", r.get("model_version"));
        out.put("playerId", r.get("player_id"));
        out.put("nickname", r.get("nickname"));
        out.put("assetId", r.get("owned_asset_id"));
        out.put("assetDisabled", r.get("disabled_at") != null);
        out.put("assetDisabledReason", r.get("disabled_reason"));
        out.put("contentAssetId", r.get("content_asset_id"));
        out.put("contentKey", r.get("content_key"));
        out.put("contentStatus", r.get("content_status"));
        return out;
    }

    private static String reason(Reason reason) {
        if (reason == null || reason.reason() == null || reason.reason().isBlank()) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "사유를 적어 주세요.");
        }
        return reason.reason().trim();
    }

    private static UUID uuidOrNull(String value) {
        try {
            return UUID.fromString(value);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
