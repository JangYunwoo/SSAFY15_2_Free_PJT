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
    private final com.ssafy.seoulisland.storage.ObjectStorage storage;

    public VehicleImageJobService(JdbcClient db, CustomizationStore store, CustomizationFileService files,
            CustomizationContract contract, IdempotentOperations operations, JsonMapper json,
            com.ssafy.seoulisland.storage.ObjectStorage storage) {
        this.db = db;
        this.storage = storage;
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
        if (!Boolean.TRUE.equals(request.rightsConfirmed())) {
            // 남의 사진 · 저작물을 함부로 올리지 않도록: 사용자가 올릴 권리를 확인해야 접수한다 (기록은 job 에)
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "사진을 올릴 권리가 있는지 확인해 주세요.",
                    "field", "rightsConfirmed");
        }
        String fingerprint = request.fileId() + "|" + request.vehicleAssetId() + "|" + request.templateCode()
                + "|" + request.templateVersion() + "|rights";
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
                        "maxBytes", limits.path("maxBytes").asLong(), "reason", "too-large");
            }
            // 해상도 · 픽셀 수도 접수할 때 본다 (예전에는 worker 까지 가서야 실패했다). 값은 finalize 가 실제 이미지에서 잰 것
            int minSide = limits.path("minSidePx").asInt();
            long maxPixels = limits.path("maxPixels").asLong();
            if (source.widthPx() == null || source.heightPx() == null) {
                throw ApiV1Exception.detailed(ErrorCode.UNSUPPORTED_IMAGE, "사진 크기를 알 수 없습니다.", "reason", "unknown-size");
            }
            if (Math.min(source.widthPx(), source.heightPx()) < minSide) {
                throw ApiV1Exception.detailed(ErrorCode.UNSUPPORTED_IMAGE,
                        "사진이 너무 작습니다. 짧은 변이 " + minSide + "px 이상이어야 합니다.",
                        "reason", "too-small", "minSidePx", minSide, "width", source.widthPx(), "height", source.heightPx());
            }
            if ((long) source.widthPx() * source.heightPx() > maxPixels) {
                throw ApiV1Exception.detailed(ErrorCode.UNSUPPORTED_IMAGE, "사진 화소가 너무 많습니다.",
                        "reason", "too-many-pixels", "maxPixels", maxPixels);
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
            // 보관하는 원본에서도 EXIF · GPS · XMP 를 걷어낸다 (방향만 남김). 새 키에 쓰고 커밋 뒤 옛 객체를 지운다
            source = files.stripPhotoMetadata(playerId, source, limits.path("maxBytes").asLong());

            UUID jobId = UUID.randomUUID();
            Instant now = Instant.now();
            db.sql("""
                    INSERT INTO vehicle_image_jobs (id, requester_player_id, vehicle_asset_id, source_file_id,
                        template_code, template_version, status, progress_percent, attempt, request_operation_id,
                        created_at, queued_at, updated_at, rights_confirmed_at, source_metadata_stripped)
                    VALUES (?, ?, ?, ?, ?, ?, 'QUEUED', 0, 1, ?, ?, ?, ?, ?, TRUE)
                    """).params(jobId, playerId, vehicle.id(), source.id(), vehicle.templateCode(),
                            vehicle.templateVersion(), operationId, utc(now), utc(now), utc(now), utc(now)).update();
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
        if (!sourceAvailable(job.sourceFileId())) {
            // 원본을 지웠거나 보존 기간이 지나 정리됨: 다시 분석할 사진이 없다 (worker 까지 보내 모호하게 실패시키지 않음)
            throw ApiV1Exception.detailed(ErrorCode.JOB_NOT_RETRYABLE, "원본 사진이 지워져 다시 시도할 수 없습니다. 사진을 새로 올려 주세요.",
                    "jobId", jobId, "reason", "source-deleted");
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

    /**
     * 새로고침 · 재접속 복구: 내 가장 최근 분석 (하루 안). 진행 중이면 이어서 지켜보고, 끝났으면 결과를 다시 보여 준다.
     * 없으면 빈 값.
     */
    @Transactional(readOnly = true)
    public Optional<JobResponse> latest(UUID playerId) {
        return db.sql(JOB_SELECT + " WHERE requester_player_id = ? AND created_at > now() - interval '1 day'"
                        + " ORDER BY created_at DESC, id DESC LIMIT 1")
                .param(playerId).query(VehicleImageJobService::job).optional()
                .map(job -> get(playerId, job.id()));
    }

    /**
     * 내가 올린 원본 사진 지우기 (분석이 끝난 뒤). 저장소 객체를 바로 지우고 파일 행에 정리 표시.
     * 분석 결과 후보는 남는다 (사진 픽셀이 들어 있지 않음). 진행 중이면 409 — 먼저 취소.
     * 같은 사진을 다른 기능(3D 생성 입력 · 내 그림 스티커 원본 · 그린 탈것)이 쓰면 그 기능의 보존 규칙을 따르므로 지우지 않는다.
     */
    @Transactional
    public void deleteSource(UUID playerId, UUID jobId) {
        Job job = findOwned(playerId, jobId, true);
        if (!TERMINAL.contains(job.status())) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION, "분석 중에는 사진을 지울 수 없습니다. 먼저 취소해 주세요.",
                    "jobId", jobId, "status", job.status());
        }
        db.sql("UPDATE vehicle_image_jobs SET retryable = FALSE, updated_at = now() WHERE id = ?").param(jobId).update();
        if (sharedElsewhere(job.sourceFileId())) {
            return;
        }
        db.sql("SELECT storage_key FROM uploaded_files WHERE id = ? AND purged_at IS NULL FOR UPDATE")
                .param(job.sourceFileId()).query(String.class).optional().ifPresent(key -> {
                    storage.delete(key);
                    db.sql("UPDATE uploaded_files SET purged_at = now(), expires_at = now() WHERE id = ?")
                            .param(job.sourceFileId()).update();
                });
    }

    private boolean sourceAvailable(UUID fileId) {
        return db.sql("SELECT count(*) FROM uploaded_files WHERE id = ? AND purged_at IS NULL"
                + " AND (expires_at IS NULL OR expires_at > now())").param(fileId).query(Long.class).single() > 0;
    }

    /** 사진 분석 말고 다른 기능이 그 업로드를 쓰는가 */
    private boolean sharedElsewhere(UUID fileId) {
        return db.sql("""
                SELECT (SELECT count(*) FROM generation_job_inputs WHERE uploaded_file_id = ?)
                     + (SELECT count(*) FROM customization_decal_files WHERE source_file_id = ?)
                     + (SELECT count(*) FROM drawn_vehicles WHERE source_file_id = ? OR side_source_file_id = ?)
                """).params(fileId, fileId, fileId, fileId).query(Long.class).single() > 0;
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
