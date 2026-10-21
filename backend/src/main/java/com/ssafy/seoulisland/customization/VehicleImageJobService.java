package com.ssafy.seoulisland.customization;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.customization.CustomizationFileService.SourceFile;
import com.ssafy.seoulisland.customization.CustomizationStore.Vehicle;
import com.ssafy.seoulisland.customization.IdempotentOperations.Reply;
import com.ssafy.seoulisland.customization.IdempotentOperations.Result;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.AnalyzeRequest;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.JobAccepted;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.JobCancelled;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.JobError;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.JobResponse;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

import tools.jackson.databind.json.JsonMapper;

/**
 * 사진 분석 작업 — 사용자 API (docs/api/vehicle-customization-api.md §6).
 *
 * <p>GLB 생성 작업(generation_jobs)과 표·상태가 분리된다. 분석은 재화를 쓰지 않고, 실패·취소·timeout·재시도는
 * preset·장착·재화를 바꾸지 않는다. 결과 후보는 사용자가 편집기에서 저장할 때만 preset 이 된다.
 */
@Service
public class VehicleImageJobService {

    static final String OP_ANALYZE = "VEHICLE_IMAGE_ANALYZE";
    static final String EVENT_QUEUED = "VEHICLE_IMAGE_JOB_QUEUED";
    static final String AGGREGATE = "VEHICLE_IMAGE_JOB";

    static final Set<String> TERMINAL = Set.of("COMPLETED", "FAILED", "TIMEOUT", "CANCELLED");

    /** 작업 한 건. */
    record Job(UUID id, UUID requesterId, UUID vehicleAssetId, UUID sourceFileId, String templateCode,
            int templateVersion, String status, int progressPercent, int attempt, boolean retryable,
            String errorCode, String errorMessage, String errorReason, String leasedBy, String leaseTokenHash,
            Instant leaseExpiresAt, Instant cancelRequestedAt, Instant createdAt, Instant updatedAt) {
    }

    static final String JOB_SELECT = """
            SELECT id, requester_player_id, vehicle_asset_id, source_file_id, template_code, template_version, status,
                   progress_percent, attempt, retryable, error_code, error_message, error_reason, leased_by,
                   lease_token_hash, lease_expires_at, cancel_requested_at, created_at, updated_at
              FROM vehicle_image_jobs
            """;

    private final JdbcClient db;
    private final CustomizationStore store;
    private final CustomizationFileService files;
    private final CustomizationContract contract;
    private final IdempotentOperations operations;
    private final JsonMapper json;

    public VehicleImageJobService(JdbcClient db, CustomizationStore store, CustomizationFileService files,
            CustomizationContract contract, IdempotentOperations operations, JsonMapper json) {
        this.db = db;
        this.store = store;
        this.files = files;
        this.contract = contract;
        this.operations = operations;
        this.json = json;
    }

    /**
     * 분석 접수. 한 트랜잭션에서: finalize(CLEAN) → 파일 소유권 → 차량 소유권 → 템플릿 호환 →
     * 작업 QUEUED → outbox {@code VEHICLE_IMAGE_JOB_QUEUED}.
     */
    @Transactional
    public Result analyze(UUID playerId, String idempotencyKey, AnalyzeRequest request) {
        if (request == null || request.fileId() == null || request.vehicleAssetId() == null
                || request.templateCode() == null || request.templateVersion() == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST,
                    "fileId · vehicleAssetId · templateCode · templateVersion 을 입력해 주세요.");
        }
        String fingerprint = request.fileId() + "|" + request.vehicleAssetId() + "|" + request.templateCode()
                + "|" + request.templateVersion();
        return operations.execute(playerId, OP_ANALYZE, idempotencyKey, fingerprint, operationId -> {
            SourceFile source = files.requireCleanUpload(playerId, request.fileId(), false);
            var limits = contract.photoAnalysisLimits();
            Set<String> mimeTypes = new java.util.HashSet<>();
            limits.path("mimeTypes").forEach(value -> mimeTypes.add(value.asString()));
            if (!mimeTypes.contains(source.mimeType())) {
                throw ApiV1Exception.detailed(ErrorCode.UNSUPPORTED_IMAGE, "JPG · PNG · WebP 사진만 분석할 수 있습니다.",
                        "mimeType", source.mimeType());
            }
            if (source.sizeBytes() > limits.path("maxBytes").asLong()) {
                throw ApiV1Exception.detailed(ErrorCode.UNSUPPORTED_IMAGE, "사진이 너무 큽니다.",
                        "maxBytes", limits.path("maxBytes").asLong());
            }
            Vehicle vehicle = store.requireVehicle(playerId, request.vehicleAssetId());
            store.requireCustomizable(vehicle);
            store.requireUsable(vehicle);
            if (!vehicle.templateCode().equals(request.templateCode())
                    || vehicle.templateVersion() != request.templateVersion()) {
                throw ApiV1Exception.detailed(ErrorCode.INCOMPATIBLE_TEMPLATE, "이 차의 템플릿과 맞지 않습니다.",
                        "templateCode", request.templateCode(), "templateVersion", request.templateVersion());
            }
            requireNoActiveJob(playerId);

            UUID jobId = UUID.randomUUID();
            Instant now = Instant.now();
            db.sql("""
                    INSERT INTO vehicle_image_jobs (id, requester_player_id, vehicle_asset_id, source_file_id,
                        template_code, template_version, status, progress_percent, attempt, request_operation_id,
                        created_at, queued_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, 'QUEUED', 0, 1, ?, ?, ?, ?)
                    """).params(jobId, playerId, vehicle.id(), source.id(), vehicle.templateCode(),
                            vehicle.templateVersion(), operationId, utc(now), utc(now), utc(now)).update();
            outbox(operationId, jobId, 1);
            return new Reply(202, new JobAccepted(jobId, "QUEUED", 1));
        });
    }

    @Transactional(readOnly = true)
    public JobResponse get(UUID playerId, UUID jobId) {
        Job job = findOwned(playerId, jobId, false);
        var candidates = db.sql("SELECT candidates_json::text FROM vehicle_image_job_results WHERE job_id = ?")
                .param(jobId).query(String.class).optional()
                .map(json::readTree)
                .orElseGet(json::createArrayNode);
        JobError error = job.errorCode() == null ? null
                : new JobError(job.errorCode(), job.errorMessage(), job.errorReason());
        return new JobResponse(job.id(), job.vehicleAssetId(), job.status(), job.progressPercent(), job.attempt(),
                job.retryable(), error, candidates, job.createdAt(), job.updatedAt());
    }

    /**
     * FAILED(retryable) · TIMEOUT 만 다시 대기열로. attempt + 1 (상한 3), lease 를 비운다 —
     * 다음 claim 이 새 fencing token 을 발급하므로 옛 worker 의 보고는 모두 JOB_LEASE_LOST 가 된다.
     */
    @Transactional
    public JobAccepted retry(UUID playerId, UUID jobId) {
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(playerId).query(UUID.class).optional()
                .orElseThrow(ApiV1Exception::notFound);
        Job job = findOwned(playerId, jobId, true);
        boolean retryableState = "TIMEOUT".equals(job.status()) || ("FAILED".equals(job.status()) && job.retryable());
        if (!retryableState || job.attempt() >= contract.maxAttempts()) {
            throw ApiV1Exception.detailed(ErrorCode.JOB_NOT_RETRYABLE, "다시 시도할 수 없는 분석입니다.",
                    "jobId", jobId, "status", job.status(), "attempt", job.attempt(),
                    "maxAttempts", contract.maxAttempts());
        }
        requireNoActiveJob(playerId);
        Instant now = Instant.now();
        int attempt = job.attempt() + 1;
        db.sql("""
                UPDATE vehicle_image_jobs
                   SET status = 'QUEUED', attempt = ?, progress_percent = 0, retryable = FALSE,
                       error_code = NULL, error_message = NULL, error_reason = NULL,
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL, heartbeat_at = NULL,
                       cancel_requested_at = NULL, started_at = NULL, finished_at = NULL,
                       queued_at = ?, updated_at = ?
                 WHERE id = ?
                """).params(attempt, utc(now), utc(now), jobId).update();
        outbox(null, jobId, attempt);
        return new JobAccepted(jobId, "QUEUED", attempt);
    }

    /**
     * QUEUED 는 바로 CANCELLED. 진행 중이면 {@code cancel_requested_at} 을 남기고 CANCELLED 로 바꾸며 lease 를 끊는다
     * (이후 worker 보고는 JOB_LEASE_LOST). 끝난 작업은 422.
     */
    @Transactional
    public JobCancelled cancel(UUID playerId, UUID jobId) {
        Job job = findOwned(playerId, jobId, true);
        if (TERMINAL.contains(job.status())) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION, "이미 끝난 분석입니다.",
                    "jobId", jobId, "status", job.status());
        }
        Instant now = Instant.now();
        boolean running = !"QUEUED".equals(job.status());
        db.sql("""
                UPDATE vehicle_image_jobs
                   SET status = 'CANCELLED', cancel_requested_at = ?, retryable = FALSE,
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL,
                       finished_at = ?, updated_at = ?
                 WHERE id = ?
                """).params(running ? utc(now) : null, utc(now), utc(now), jobId).update();
        return new JobCancelled(jobId, "CANCELLED");
    }

    // --- 도움 ----------------------------------------------------------------

    private Job findOwned(UUID playerId, UUID jobId, boolean lock) {
        return db.sql(JOB_SELECT + " WHERE id = ? AND requester_player_id = ?" + (lock ? " FOR UPDATE" : ""))
                .params(jobId, playerId).query(VehicleImageJobService::job).optional()
                .orElseThrow(ApiV1Exception::notFound);
    }

    private void requireNoActiveJob(UUID playerId) {
        Optional<UUID> active = db.sql("""
                SELECT id FROM vehicle_image_jobs
                 WHERE requester_player_id = ?
                   AND status IN ('QUEUED', 'ANALYZING', 'REMOVING_BACKGROUND', 'EXTRACTING_STYLE', 'GENERATING')
                """).param(playerId).query(UUID.class).optional();
        if (active.isPresent()) {
            throw ApiV1Exception.detailed(ErrorCode.ANALYSIS_IN_PROGRESS, "진행 중인 사진 분석이 있습니다.",
                    "jobId", active.get());
        }
    }

    private void outbox(UUID operationId, UUID jobId, int attempt) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("jobId", jobId.toString());
        payload.put("attempt", attempt);
        db.sql("""
                INSERT INTO outbox_events (id, business_operation_id, event_type, aggregate_type, aggregate_id, payload_json)
                VALUES (?, ?, ?, ?, ?, CAST(? AS jsonb))
                """).params(UUID.randomUUID(), operationId, EVENT_QUEUED, AGGREGATE, jobId,
                        json.writeValueAsString(payload)).update();
    }

    static Job job(ResultSet rs, int row) throws SQLException {
        return new Job(
                rs.getObject("id", UUID.class),
                rs.getObject("requester_player_id", UUID.class),
                rs.getObject("vehicle_asset_id", UUID.class),
                rs.getObject("source_file_id", UUID.class),
                rs.getString("template_code"),
                rs.getInt("template_version"),
                rs.getString("status"),
                rs.getInt("progress_percent"),
                rs.getInt("attempt"),
                rs.getBoolean("retryable"),
                rs.getString("error_code"),
                rs.getString("error_message"),
                rs.getString("error_reason"),
                rs.getString("leased_by"),
                rs.getString("lease_token_hash"),
                CustomizationStore.instant(rs, "lease_expires_at"),
                CustomizationStore.instant(rs, "cancel_requested_at"),
                CustomizationStore.instant(rs, "created_at"),
                CustomizationStore.instant(rs, "updated_at"));
    }

    static java.time.OffsetDateTime utc(Instant instant) {
        return CustomizationStore.utc(instant);
    }
}
