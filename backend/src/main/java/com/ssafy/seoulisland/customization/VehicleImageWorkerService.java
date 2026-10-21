package com.ssafy.seoulisland.customization;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.customization.CustomizationValidator.Validated;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.ClaimResponse;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.ClaimedLimits;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.ClaimedSource;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.ClaimedTemplate;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.CompleteRequest;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.CompleteResponse;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.FailRequest;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.FailResponse;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.HeartbeatRequest;
import com.ssafy.seoulisland.customization.VehicleImageJobDtos.HeartbeatResponse;
import com.ssafy.seoulisland.customization.VehicleImageJobService.Job;
import com.ssafy.seoulisland.generation.worker.LeaseTokens;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * 사진 분석 worker 내부 API (docs/api/vehicle-customization-api.md §7).
 *
 * <p>claim 은 {@code FOR UPDATE SKIP LOCKED} 로 가장 오래 기다린 QUEUED 를 집어 ANALYZING 으로 바꾸고
 * 새 fencing token 과 lease(120초)를 발급한다. heartbeat·complete·fail 은 token 해시·worker·attempt·lease 미만료·
 * 진행 중 상태가 모두 맞아야 한다. 하나라도 어긋나면 {@code 409 JOB_LEASE_LOST} — 재시도·재claim 뒤 옛 worker 의
 * 늦은 보고가 새 결과를 덮어쓰지 못한다.
 *
 * <p>worker 를 믿지 않는다. complete 의 후보는 각각 Customization v1 으로 다시 검증하고(source image,
 * 같은 차·템플릿, stock 만), 결과 저장과 COMPLETED 전환을 한 트랜잭션에서 한다.
 */
@Service
public class VehicleImageWorkerService {

    static final Set<String> RUNNING = Set.of("ANALYZING", "REMOVING_BACKGROUND", "EXTRACTING_STYLE", "GENERATING");

    private static final String CANDIDATE_ID_PATTERN = "^[a-z0-9][a-z0-9-]{0,39}$";
    private static final int LABEL_MAX = 40;
    private static final int MESSAGE_MAX = 500;
    private static final int REASON_MAX = 60;
    private static final int ANALYSIS_MAX_BYTES = 65536;
    private static final int METRICS_MAX_BYTES = 4096;

    private final JdbcClient db;
    private final CustomizationContract contract;
    private final CustomizationValidator validator;
    private final ObjectStorage storage;
    private final StorageProperties storageProperties;
    private final JsonMapper json;

    public VehicleImageWorkerService(JdbcClient db, CustomizationContract contract, CustomizationValidator validator,
            ObjectStorage storage, StorageProperties storageProperties, JsonMapper json) {
        this.db = db;
        this.contract = contract;
        this.validator = validator;
        this.storage = storage;
        this.storageProperties = storageProperties;
        this.json = json;
    }

    private Duration leaseDuration() {
        return Duration.ofSeconds(contract.analysisJob().path("leaseSeconds").asLong());
    }

    // --- claim -------------------------------------------------------------

    @Transactional
    public Optional<ClaimResponse> claim(String workerId) {
        Optional<UUID> picked = db.sql("""
                SELECT id FROM vehicle_image_jobs
                 WHERE status = 'QUEUED'
                 ORDER BY queued_at, id
                 LIMIT 1
                 FOR UPDATE SKIP LOCKED
                """).query(UUID.class).optional();
        if (picked.isEmpty()) {
            return Optional.empty();
        }
        UUID jobId = picked.get();
        Instant now = Instant.now();
        Instant expiresAt = now.plus(leaseDuration());
        String token = LeaseTokens.issue();
        db.sql("""
                UPDATE vehicle_image_jobs
                   SET status = 'ANALYZING', progress_percent = ?, leased_by = ?, lease_token_hash = ?,
                       lease_expires_at = ?, heartbeat_at = ?, started_at = COALESCE(started_at, ?), updated_at = ?
                 WHERE id = ?
                """).params(contract.progressFor("ANALYZING"), workerId, LeaseTokens.hash(token),
                        utc(expiresAt), utc(now), utc(now), utc(now), jobId).update();

        Job job = load(jobId, false);
        var source = db.sql("SELECT storage_key, mime_type, size_bytes, checksum FROM uploaded_files WHERE id = ?")
                .param(job.sourceFileId())
                .query((rs, n) -> new ClaimedSource(
                        storage.presignDownload(rs.getString("storage_key"), storageProperties.previewUrlTtl()).toString(),
                        rs.getString("mime_type"), rs.getLong("size_bytes"), rs.getString("checksum")))
                .single();
        var limits = contract.photoAnalysisLimits();
        return Optional.of(new ClaimResponse(job.id(), job.attempt(), token, expiresAt, job.vehicleAssetId(),
                new ClaimedTemplate(job.templateCode(), job.templateVersion()), source,
                new ClaimedLimits(limits.path("maxBytes").asLong(), limits.path("minSidePx").asInt(),
                        limits.path("maxPixels").asLong())));
    }

    // --- heartbeat ---------------------------------------------------------

    /** 상태는 전이표를 따라 앞으로만 간다(같은 상태 유지는 허용). 응답의 cancelRequested 로 취소를 전달한다. */
    @Transactional
    public HeartbeatResponse heartbeat(String workerId, String leaseToken, UUID jobId, HeartbeatRequest request) {
        if (request == null || request.status() == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "status 를 입력해 주세요.");
        }
        Job job = requireLease(workerId, leaseToken, jobId, request.attempt());
        String next = request.status();
        if (!contract.heartbeatStatuses().contains(next)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "heartbeat 로 보낼 수 없는 상태입니다.",
                    "status", next, "allowed", contract.heartbeatStatuses());
        }
        if (!next.equals(job.status()) && !contract.canTransition(job.status(), next)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION, "상태는 앞으로만 바꿀 수 있습니다.",
                    "jobId", jobId, "currentStatus", job.status(), "requestedStatus", next);
        }
        Integer requested = request.progressPercent();
        if (requested != null && (requested < 0 || requested > 100)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "progressPercent 는 0~100 입니다.",
                    "progressPercent", requested);
        }
        Integer fallback = contract.progressFor(next);
        int progress = Math.max(job.progressPercent(), requested != null ? requested : (fallback == null ? 0 : fallback));
        Instant now = Instant.now();
        Instant expiresAt = now.plus(leaseDuration());
        db.sql("""
                UPDATE vehicle_image_jobs
                   SET status = ?, progress_percent = ?, lease_expires_at = ?, heartbeat_at = ?, updated_at = ?
                 WHERE id = ?
                """).params(next, progress, utc(expiresAt), utc(now), utc(now), jobId).update();
        return new HeartbeatResponse(jobId, next, job.cancelRequestedAt() != null, expiresAt);
    }

    // --- complete ----------------------------------------------------------

    @Transactional
    public CompleteResponse complete(String workerId, String leaseToken, UUID jobId, CompleteRequest request) {
        if (request == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "본문이 필요합니다.");
        }
        Job job = requireLease(workerId, leaseToken, jobId, request.attempt());
        if (!contract.canTransition(job.status(), "COMPLETED")) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION, "아직 완료할 수 없는 단계입니다.",
                    "jobId", jobId, "currentStatus", job.status());
        }
        ArrayNode candidates = validateCandidates(job, request.candidates());
        JsonNode analysis = request.analysis() == null || request.analysis().isNull()
                ? json.createObjectNode() : request.analysis();
        if (!analysis.isObject()) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "analysis 는 객체여야 합니다.", "field", "analysis");
        }
        if (bytes(analysis) > ANALYSIS_MAX_BYTES) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "analysis 가 너무 큽니다.",
                    "maxBytes", ANALYSIS_MAX_BYTES);
        }

        Instant now = Instant.now();
        db.sql("""
                INSERT INTO vehicle_image_job_results (job_id, candidates_json, analysis_json, created_at)
                VALUES (?, CAST(? AS jsonb), CAST(? AS jsonb), ?)
                ON CONFLICT (job_id) DO UPDATE SET candidates_json = EXCLUDED.candidates_json,
                    analysis_json = EXCLUDED.analysis_json, created_at = EXCLUDED.created_at
                """).params(jobId, json.writeValueAsString(candidates), json.writeValueAsString(analysis), utc(now))
                .update();
        db.sql("""
                UPDATE vehicle_image_jobs
                   SET status = 'COMPLETED', progress_percent = ?, retryable = FALSE,
                       error_code = NULL, error_message = NULL, error_reason = NULL,
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL,
                       finished_at = ?, updated_at = ?
                 WHERE id = ?
                """).params(contract.progressFor("COMPLETED"), utc(now), utc(now), jobId).update();
        return new CompleteResponse(jobId, "COMPLETED");
    }

    /**
     * 후보 검증: 1..5개, candidateId 형식·중복, label 1..40자, customization 은 Customization v1 +
     * source image + 같은 차·템플릿 + stock decal 만. 저장하는 것은 정규화한 사본이다.
     */
    private ArrayNode validateCandidates(Job job, JsonNode candidates) {
        int max = contract.maxCandidates();
        if (candidates == null || !candidates.isArray() || candidates.isEmpty() || candidates.size() > max) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "후보는 1~" + max + "개여야 합니다.",
                    "field", "candidates", "maxCandidates", max);
        }
        ArrayNode out = json.createArrayNode();
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < candidates.size(); i++) {
            String base = "/candidates/" + i;
            JsonNode candidate = candidates.get(i);
            if (!candidate.isObject()) {
                throw invalidCandidate(base, "후보는 객체여야 함");
            }
            for (String field : candidate.propertyNames()) {
                if (!Set.of("candidateId", "label", "customization", "metrics").contains(field)) {
                    throw invalidCandidate(base + "/" + field, "알 수 없는 필드");
                }
            }
            JsonNode id = candidate.path("candidateId");
            if (!id.isString() || !id.asString().matches(CANDIDATE_ID_PATTERN) || !ids.add(id.asString())) {
                throw invalidCandidate(base + "/candidateId", "형식이 틀리거나 중복됨");
            }
            JsonNode label = candidate.path("label");
            if (!label.isString() || label.asString().isBlank()
                    || label.asString().codePointCount(0, label.asString().length()) > LABEL_MAX) {
                throw invalidCandidate(base + "/label", "1~" + LABEL_MAX + "자 문자열이어야 함");
            }
            JsonNode metrics = candidate.get("metrics");
            if (metrics != null && (!metrics.isObject() || bytes(metrics) > METRICS_MAX_BYTES)) {
                throw invalidCandidate(base + "/metrics", "객체여야 하고 " + METRICS_MAX_BYTES + " 바이트 이하");
            }

            Validated validated;
            try {
                validated = validator.validate(candidate.get("customization"), job.vehicleAssetId(),
                        job.templateCode(), job.templateVersion());
            } catch (ApiV1Exception e) {
                if (e.code() == ErrorCode.INVALID_CUSTOMIZATION) {
                    throw invalidCandidate(base + "/customization" + e.details().getOrDefault("path", ""),
                            String.valueOf(e.details().get("reason")));
                }
                throw e;
            }
            if (!"image".equals(validated.source())) {
                throw invalidCandidate(base + "/customization/source", "분석 결과는 source image 여야 함");
            }
            if (!validated.uploadFileIds().isEmpty()) {
                throw invalidCandidate(base + "/customization/decals", "분석 결과는 stock decal 만 참조할 수 있음");
            }
            ObjectNode normalized = json.createObjectNode();
            normalized.put("candidateId", id.asString());
            normalized.put("label", label.asString());
            normalized.set("customization", validated.data());
            normalized.set("metrics", metrics == null ? json.createObjectNode() : metrics);
            out.add(normalized);
        }
        return out;
    }

    // --- fail --------------------------------------------------------------

    /**
     * 실패 보고. 사용자 원인(흐림·여러 대 등)은 다시 해도 같으니 retryable=false 로 고정한다.
     * 인프라 원인은 attempt 상한 안에서만 retryable 이다.
     */
    @Transactional
    public FailResponse fail(String workerId, String leaseToken, UUID jobId, FailRequest request) {
        if (request == null || request.errorCode() == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "errorCode 를 입력해 주세요.");
        }
        Job job = requireLease(workerId, leaseToken, jobId, request.attempt());
        Set<String> userCodes = contract.workerErrorCodes("user");
        Set<String> infraCodes = contract.workerErrorCodes("infra");
        String code = request.errorCode();
        if (!userCodes.contains(code) && !infraCodes.contains(code)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "알 수 없는 오류 코드입니다.",
                    "errorCode", code);
        }
        boolean retryable = infraCodes.contains(code)
                && !Boolean.FALSE.equals(request.retryable())
                && job.attempt() < contract.maxAttempts();
        String message = clip(request.errorMessage(), MESSAGE_MAX);
        String reason = clip(request.reason(), REASON_MAX);
        // worker 가 자기 deadline 을 넘겼다고 알리면 실패가 아니라 시간 초과다 (lease 만료 복구와 같은 TIMEOUT 상태)
        String status = "JOB_TIMEOUT".equals(code) ? "TIMEOUT" : "FAILED";
        Instant now = Instant.now();
        db.sql("""
                UPDATE vehicle_image_jobs
                   SET status = ?, retryable = ?, error_code = ?, error_message = ?, error_reason = ?,
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL,
                       finished_at = ?, updated_at = ?
                 WHERE id = ?
                """).params(status, retryable, code, message, reason, utc(now), utc(now), jobId).update();
        return new FailResponse(jobId, status, retryable);
    }

    // --- lease -------------------------------------------------------------

    /**
     * 작업 행을 잠그고 lease 를 확인한다. token 해시·worker·attempt·만료·진행 중 상태 중 하나라도 틀리면 409.
     * 어떤 조건이 틀렸는지는 알려 주지 않는다.
     */
    private Job requireLease(String workerId, String leaseToken, UUID jobId, Integer attempt) {
        Job job = load(jobId, true);
        boolean held = leaseToken != null && !leaseToken.isBlank()
                && RUNNING.contains(job.status())
                && job.leaseTokenHash() != null
                && job.leaseTokenHash().equals(LeaseTokens.hash(leaseToken))
                && workerId.equals(job.leasedBy())
                && attempt != null && attempt == job.attempt()
                && job.leaseExpiresAt() != null && job.leaseExpiresAt().isAfter(Instant.now());
        if (!held) {
            throw ApiV1Exception.detailed(ErrorCode.JOB_LEASE_LOST, "작업 임대가 끊겼습니다.", "jobId", jobId);
        }
        return job;
    }

    private Job load(UUID jobId, boolean lock) {
        return db.sql(VehicleImageJobService.JOB_SELECT + " WHERE id = ?" + (lock ? " FOR UPDATE" : ""))
                .param(jobId).query(VehicleImageJobService::job).optional()
                .orElseThrow(ApiV1Exception::notFound);
    }

    private int bytes(JsonNode node) {
        return json.writeValueAsString(node).getBytes(StandardCharsets.UTF_8).length;
    }

    private static ApiV1Exception invalidCandidate(String path, String reason) {
        return CustomizationValidator.invalid(path, reason);
    }

    private static String clip(String value, int max) {
        if (value == null) {
            return null;
        }
        String trimmed = value.strip();
        if (trimmed.isEmpty()) {
            return null;
        }
        return trimmed.length() <= max ? trimmed : trimmed.substring(0, max);
    }

    private static java.time.OffsetDateTime utc(Instant instant) {
        return CustomizationStore.utc(instant);
    }
}
