package com.ssafy.seoulisland.generation.worker;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.analytics.AnalyticsRecorder;
import com.ssafy.seoulisland.analytics.FailureCodes;
import com.ssafy.seoulisland.config.GenerationProperties;
import com.ssafy.seoulisland.config.WorkerProperties;
import com.ssafy.seoulisland.generation.AssetStyleProfile;
import com.ssafy.seoulisland.generation.FilePurpose;
import com.ssafy.seoulisland.generation.GenerationArtifact;
import com.ssafy.seoulisland.generation.ops.GenerationObservability.GenerationJobEvent;
import com.ssafy.seoulisland.generation.GenerationArtifactRepository;
import com.ssafy.seoulisland.generation.GenerationJob;
import com.ssafy.seoulisland.generation.GenerationJobInputRepository;
import com.ssafy.seoulisland.generation.GenerationJobRepository;
import com.ssafy.seoulisland.generation.GenerationProfileRepository;
import com.ssafy.seoulisland.generation.GenerationProfiles;
import com.ssafy.seoulisland.generation.JobStatus;
import com.ssafy.seoulisland.generation.UploadedFile;
import com.ssafy.seoulisland.generation.UploadedFileRepository;
import com.ssafy.seoulisland.generation.ValidationStatus;
import com.ssafy.seoulisland.generation.VehicleTemplate;
import com.ssafy.seoulisland.generation.charge.GenerationChargeService;
import com.ssafy.seoulisland.generation.content.ContentAssetService;
import com.ssafy.seoulisland.generation.validation.GlbValidator;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.ClaimResponse;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.ClaimedInput;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.ClaimedProfile;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.ClaimedStyle;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.ClaimedTemplate;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.CompleteRequest;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.CompleteResponse;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.FailRequest;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.FailResponse;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.HeartbeatRequest;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.HeartbeatResponse;
import com.ssafy.seoulisland.generation.worker.WorkerDtos.UploadTicket;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.PresignedUpload;

import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.PersistenceContext;
import tools.jackson.databind.ObjectMapper;

/**
 * worker 전용 작업 처리.
 *
 * <p>사용자 API 와 신뢰 경계가 다르다. worker 는 서비스 자격으로 인증하지만, 그렇다고
 * 보고 내용을 그대로 믿지는 않는다. complete 가 들어오면 서버가 올라온 GLB 를 직접 열어
 * 검사한 결과만 저장으로 넘어간다.
 */
@Service
public class WorkerJobService {

    /** 결과 GLB 를 메모리로 읽을 때의 상한. 템플릿 상한보다 넉넉히 잡아 "너무 큼"을 판정할 수 있게 한다. */
    private static final long GLB_READ_LIMIT_BYTES = 128L * 1024 * 1024;

    private static final String MODEL_CONTENT_TYPE = "model/gltf-binary";
    private static final String THUMBNAIL_CONTENT_TYPE = "image/png";

    private final GenerationJobRepository jobs;
    private final GenerationJobInputRepository jobInputs;
    private final GenerationArtifactRepository artifacts;
    private final UploadedFileRepository files;
    private final ObjectStorage storage;
    private final GlbValidator validator;
    private final WorkerProperties workerProperties;
    private final GenerationProperties generation;
    private final ObjectMapper json;
    private final ApplicationEventPublisher events;
    private final AnalyticsRecorder analytics;
    private final GenerationChargeService billing;
    private final GenerationProfiles profileLimits;
    private final GenerationProfileRepository profiles;
    private final ContentAssetService contentAssets;
    private final com.ssafy.seoulisland.vehicle.VehicleQualityWarnings quality;

    @PersistenceContext
    private EntityManager entityManager;

    public WorkerJobService(GenerationJobRepository jobs, GenerationJobInputRepository jobInputs,
            GenerationArtifactRepository artifacts, UploadedFileRepository files,
            ObjectStorage storage, GlbValidator validator,
            WorkerProperties workerProperties, GenerationProperties generation, ObjectMapper json,
            ApplicationEventPublisher events, AnalyticsRecorder analytics, GenerationChargeService billing,
            GenerationProfiles profileLimits, GenerationProfileRepository profiles,
            ContentAssetService contentAssets, com.ssafy.seoulisland.vehicle.VehicleQualityWarnings quality) {
        this.jobs = jobs;
        this.jobInputs = jobInputs;
        this.artifacts = artifacts;
        this.files = files;
        this.storage = storage;
        this.validator = validator;
        this.workerProperties = workerProperties;
        this.generation = generation;
        this.json = json;
        this.events = events;
        this.analytics = analytics;
        this.billing = billing;
        this.profileLimits = profileLimits;
        this.profiles = profiles;
        this.contentAssets = contentAssets;
        this.quality = quality;
    }

    // --- claim -------------------------------------------------------------

    /**
     * 대기열에서 작업 하나를 집는다.
     *
     * <p>{@code FOR UPDATE SKIP LOCKED} 로 집으므로 worker 를 여러 대로 늘려도 같은 행을
     * 두 번 집지 않는다. 잠긴 행은 기다리지 않고 건너뛴다 (docs/mvp.md:1001).
     */
    @Transactional
    public Optional<ClaimResponse> claim(String workerId) {
        return claim(workerId,List.of("LEGACY"));
    }

    @Transactional
    public Optional<ClaimResponse> claim(String workerId,List<String> modes) {
        Optional<GenerationJob> picked = jobs.claimNextQueuedForModes(Instant.now(),modes.isEmpty()?List.of("UNAVAILABLE"):modes);
        if (picked.isEmpty()) {
            return Optional.empty();
        }
        GenerationJob job = picked.get();
        Instant now = Instant.now();

        String leaseToken = LeaseTokens.issue();
        job.assignLease(workerId, LeaseTokens.hash(leaseToken),
                now.plus(workerProperties.getLeaseDuration()), now);

        return Optional.of(new ClaimResponse(
                job.getId(),
                leaseToken,
                job.getLeaseExpiresAt(),
                job.getJobType(),
                job.getModelName(),
                job.getModelVersion(),
                job.getAttemptCount(),
                job.getGenerationMode(),
                template(job.getVehicleTemplate()),
                style(job.getStyleProfile()),
                inputs(job),
                uploadTickets(job),
                profile(job),
                contentAssets.claimContext(job.getId()).orElse(null)));
    }

    // --- heartbeat ---------------------------------------------------------

    /**
     * 살아 있음을 알리고 lease 를 연장한다.
     *
     * <p>응답의 {@code cancelRequested} 가 사용자 취소를 worker 에게 전달하는 유일한 통로다.
     * 실행 중인 작업을 서버가 강제로 죽일 수는 없기 때문이다 (docs/mvp.md:792).
     */
    @Transactional
    public HeartbeatResponse heartbeat(String workerId, String leaseToken, UUID jobId, HeartbeatRequest request) {
        GenerationJob job = requireLeased(workerId, leaseToken, jobId);
        Instant now = Instant.now();
        try {
            job.progress(request.status(), request.progressPercent(), now);
        } catch (IllegalStateException e) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION, e.getMessage(),
                    "jobId", jobId, "currentStatus", job.getStatus().name(),
                    "requestedStatus", request.status().name());
        }
        // 같은 worker·같은 토큰으로 만료 시각만 미룬다.
        job.assignLease(workerId, LeaseTokens.hash(leaseToken),
                now.plus(workerProperties.getLeaseDuration()), now);

        return new HeartbeatResponse(job.getId(), job.getStatus(), job.cancelRequested(), job.getLeaseExpiresAt());
    }

    // --- complete ----------------------------------------------------------

    /**
     * 결과 보고. 여기서 서버가 GLB 를 직접 검사한다.
     *
     * <p>검사를 통과하면 작업은 SUCCEEDED 가 되고 artifact 가 PASSED 로 남아 미리보기·저장이
     * 열린다. 통과하지 못하면 artifact 를 FAILED 로 남기고 작업도 FAILED 로 끝낸다.
     * 검사에 걸린 결과를 재시도로 되돌리지 않는 이유는, 같은 입력으로 다시 만들어도 같은
     * 이유로 걸릴 가능성이 높아 GPU 를 낭비하기 때문이다. 사용자가 `/retry` 로 다시 시도할 수 있다.
     *
     * <p>생성 비용은 같은 트랜잭션에서 정산한다: 통과면 확정, 검사 실패면 환불.
     * 같은 결과를 두 번 보고하면 두 번째는 임대가 이미 반납돼 409 LEASE_INVALID 로 막히고,
     * 설령 지나가더라도 HELD 비용이 남아 있지 않아 다시 정산되지 않는다.
     */
    @Transactional
    public CompleteResponse complete(String workerId, String leaseToken, UUID jobId, CompleteRequest request) {
        // 무거운 일(GLB 읽기·검사)은 행 잠금 없이 한다. 잠근 채로 수십 MB 를 읽으면 그동안
        // 같은 작업의 heartbeat·사용자 취소가 줄줄이 기다린다. 대신 쓰기 직전에 잠그고 다시 확인한다.
        GenerationJob job = jobs.findById(jobId).orElseThrow(ApiV1Exception::notFound);
        verifyLease(job, workerId, leaseToken);

        UploadedFile model = requireResultFile(job, request.modelFileId(), FilePurpose.GENERATION_RESULT);
        UploadedFile thumbnail = request.thumbnailFileId() == null
                ? null
                : requireResultFile(job, request.thumbnailFileId(), FilePurpose.THUMBNAIL);

        byte[] glb = storage.read(model.getStorageKey(), GLB_READ_LIMIT_BYTES);
        // 프로필 기준이 있으면 그것, 없으면(차량) 작업에 고정된 템플릿 기준 — 차량은 예전과 같다
        String limitConfig = profileLimits.limitConfigFor(job);
        GlbValidator.Report report = validator.validate(glb,
                new GlbValidator.Reported(request.polygonCount(), request.fileSizeBytes(),
                        request.widthM(), request.heightM(), request.lengthM()),
                limitConfig);

        // 프로필이 LOD 2개를 요구하면(물고기) 월드 LOD 도 같은 검사기로 월드 상한에 맞춰 본다.
        Lod lodSpec = lodSpec(limitConfig);
        UploadedFile lod = null;
        byte[] lodGlb = null;
        if (lodSpec != null) {
            List<String> lodFailures = new ArrayList<>();
            if (request.lodFileId() == null) {
                lodFailures.add("월드 LOD 결과가 없습니다.");
            } else {
                lod = requireResultFile(job, request.lodFileId(), FilePurpose.GENERATION_RESULT);
                lodGlb = storage.read(lod.getStorageKey(), GLB_READ_LIMIT_BYTES);
                GlbValidator.Report lodReport = validator.validate(lodGlb,
                        new GlbValidator.Reported(request.lodPolygonCount() == null ? 0 : request.lodPolygonCount(),
                                request.lodFileSizeBytes() == null ? lodGlb.length : request.lodFileSizeBytes(),
                                request.widthM(), request.heightM(), request.lengthM()),
                        lodSpec.limitConfig());
                lodReport.failures().forEach(failure -> lodFailures.add("월드 LOD: " + failure));
            }
            if (!lodFailures.isEmpty()) {
                List<String> merged = new ArrayList<>(report.failures());
                merged.addAll(lodFailures);
                report = new GlbValidator.Report(false, List.copyOf(merged), report.checked(), report.measured(),
                        report.primaryPaint());
            }
        }

        // 검사하는 사이 lease 가 끝나 회수·재claim 됐으면 이 결과는 버린다 (같은 작업 이중 완료 방지).
        entityManager.refresh(job, LockModeType.PESSIMISTIC_WRITE);
        verifyLease(job, workerId, leaseToken);
        Instant now = Instant.now();

        markResultFiles(model, thumbnail, glb, now);
        if (lod != null && !lod.isFinalized()) {
            lod.markClean(MODEL_CONTENT_TYPE, lodGlb.length, sha256(lodGlb), null, null, now);
        }

        // 작업당 artifact 는 하나다. 재생성으로 다시 온 결과면 행을 재사용하되 파일을 새 것으로 바꾼다.
        Instant artifactExpiresAt = now.plus(generation.retention());
        GenerationArtifact artifact = artifacts.findByGenerationJobId(jobId)
                .map(existing -> {
                    existing.replaceResult(model, thumbnail, artifactExpiresAt);
                    return existing;
                })
                .orElseGet(() -> artifacts.save(new GenerationArtifact(job, model, thumbnail, artifactExpiresAt)));
        artifact.markValidated(
                report.passed() ? ValidationStatus.PASSED : ValidationStatus.FAILED,
                reportJson(report, request, job),
                request.polygonCount(), (long) glb.length,
                request.widthM(), request.heightM(), request.lengthM());

        if (report.passed()) {
            job.succeed(now);
        } else {
            job.fail("GLB_VALIDATION_FAILED", String.join(" / ", report.failures()), now);
        }
        billing.settle(job);
        if (job.getJobType() == com.ssafy.seoulisland.generation.JobType.IMAGE_TO_FISH) {
            contentAssets.onCompleted(job, report.passed(), model, lod, thumbnail);
        }
        publishFinished(job, workerId, report.passed() ? null : "GLB_VALIDATION_FAILED", now);
        return new CompleteResponse(job.getId(), job.getStatus(), artifact.getValidationStatus(), report.failures());
    }

    /**
     * 서버가 직접 만든 결과로 작업을 끝낸다 (1116 그림 모드 미리 만든 차 — GPU worker 없음).
     *
     * <p>worker 결과와 같은 길을 탄다: 결과 파일 행 → 저장소 쓰기 → 같은 GLB 검사 → artifact · 작업 종료 → 정산 · 알림.
     * 호출하는 쪽이 작업 행을 잠근 채로 부른다. {@code capability} 가 있으면 검사 보고서의 외형 능력을 그것으로 쓴다
     * (부위 이름은 서버가 가진 파일이라 믿을 수 있다).
     */
    @Transactional
    public void completeOnServer(GenerationJob job, String workerId, byte[] glb, byte[] thumbnailPng,
            GlbValidator.Reported reported, Map<String, Object> capability, Map<String, Object> metadata) {
        Instant now = Instant.now();
        Instant expiresAt = now.plus(generation.retention());
        UploadedFile model = files.save(new UploadedFile(job.getRequesterPlayer(), FilePurpose.GENERATION_RESULT,
                storage.resultKey(job.getId(), UUID.randomUUID(), "glb"), expiresAt));
        storage.write(model.getStorageKey(), glb, MODEL_CONTENT_TYPE);
        UploadedFile thumbnail = thumbnailPng == null ? null
                : files.save(new UploadedFile(job.getRequesterPlayer(), FilePurpose.THUMBNAIL,
                        storage.thumbnailKey(job.getId(), UUID.randomUUID(), "png"), expiresAt));
        if (thumbnail != null) storage.write(thumbnail.getStorageKey(), thumbnailPng, THUMBNAIL_CONTENT_TYPE);
        GlbValidator.Report report = validator.validate(glb, reported, profileLimits.limitConfigFor(job));
        markResultFiles(model, thumbnail, glb, now);
        GenerationArtifact artifact = artifacts.findByGenerationJobId(job.getId())
                .map(existing -> {
                    existing.replaceResult(model, thumbnail, expiresAt);
                    return existing;
                })
                .orElseGet(() -> artifacts.save(new GenerationArtifact(job, model, thumbnail, expiresAt)));
        CompleteRequest request = new CompleteRequest(model.getId(), thumbnail == null ? null : thumbnail.getId(),
                reported.polygonCount(), reported.fileSizeBytes(), reported.widthM(), reported.heightM(), reported.lengthM(),
                metadata);
        artifact.markValidated(report.passed() ? ValidationStatus.PASSED : ValidationStatus.FAILED,
                reportJson(report, request, job, capability),
                reported.polygonCount(), (long) glb.length, reported.widthM(), reported.heightM(), reported.lengthM());
        if (report.passed()) {
            job.succeed(now);
        } else {
            job.fail("GLB_VALIDATION_FAILED", String.join(" / ", report.failures()), now);
        }
        billing.settle(job);
        publishFinished(job, workerId, report.passed() ? null : "GLB_VALIDATION_FAILED", now);
    }

    /** 서버가 맡은 작업을 사용자 취소대로 끝낸다 (worker 가 없으니 서버가 취소 보고를 대신한다) */
    @Transactional
    public void cancelOnServer(GenerationJob job, String workerId) {
        Instant now = Instant.now();
        job.cancel(now);
        billing.settle(job);
        publishFinished(job, workerId, FailureCodes.CANCELLED, now);
    }

    // --- fail --------------------------------------------------------------

    /**
     * 실패 보고.
     *
     * <p>시스템 오류만 다시 대기열로 돌린다. 재시도 예산은 서버가 센다
     * ({@code app.generation.max-system-retries}, 기본 2 — docs/mvp.md:456).
     * worker 가 스스로 몇 번 돌릴지 정하면, 죽은 worker 의 재시도가 영영 안 끝난다.
     *
     * <p>다시 대기열로 보낼 때는 {@code app.generation.retry-backoff} 만큼 띄운다. 일시적 장애는
     * 곧바로 다시 집으면 같은 이유로 또 실패하기 쉽다. 재시도할 수 없는 오류(잘못된 입력 · 깨진
     * 결과)는 예산과 상관없이 바로 FAILED 로 끝나므로 되풀이되지 않는다.
     *
     * <p>다시 대기열로 돌릴 때는 생성 비용을 그대로 묶어 둔다. 최종 실패일 때만 환불한다.
     */
    @Transactional
    public FailResponse fail(String workerId, String leaseToken, UUID jobId, FailRequest request) {
        GenerationJob job = requireLeased(workerId, leaseToken, jobId);
        Instant now = Instant.now();
        // worker 가 단계를 안 보냈으면 마지막 heartbeat 상태가 실패 단계다.
        String stage = request.failedStage() == null || request.failedStage().isBlank()
                ? job.getStatus().name() : request.failedStage();

        boolean budgetLeft = job.getAttemptCount() < generation.maxSystemRetries();
        if (request.retryable() && budgetLeft && !job.cancelRequested()) {
            Duration delay = generation.systemRetryDelay(job.getAttemptCount() + 1);
            job.requeue(now, now.plus(delay));
            events.publishEvent(GenerationJobEvent.retrying(job.getId().toString(), job.getStatus(),
                    workerId, request.errorCode(), stage, job.getAttemptCount(), delay));
        } else {
            job.fail(request.errorCode(), request.errorMessage(), now);
            billing.settle(job);
            publishFinished(job, workerId, request.errorCode(), stage, now);
        }
        return new FailResponse(job.getId(), job.getStatus(), job.getAttemptCount());
    }

    // --- 공통 --------------------------------------------------------------

    /**
     * 종료 전이를 한 곳에서 알린다. 접수부터 끝까지 걸린 시간은 대기 시간을 포함한 사용자 체감 시간이다.
     *
     * <p>분석 이벤트는 이 트랜잭션이 커밋된 뒤에 남는다 ({@link AnalyticsRecorder}).
     * 사용자가 취소를 요청해 둔 작업이 실패로 끝나면 worker 가 보낸 코드 대신 취소로 센다.
     */
    private void publishFinished(GenerationJob job, String workerId, String reason, Instant now) {
        publishFinished(job, workerId, reason, null, now);
    }

    private void publishFinished(GenerationJob job, String workerId, String reason, String stage, Instant now) {
        events.publishEvent(GenerationJobEvent.finished(job.getId().toString(), job.getStatus(),
                workerId, reason, Duration.between(job.getCreatedAt(), now)).withStage(stage, job.getAttemptCount()));
        if (job.getStatus() == JobStatus.SUCCEEDED) {
            analytics.generationSucceeded(job);
        } else {
            analytics.generationFailed(job, job.cancelRequested() ? FailureCodes.CANCELLED : reason);
        }
    }

    /**
     * lease 소유자 확인 + 행 잠금.
     *
     * <p>worker id 와 토큰이 모두 맞고 만료 전이어야 한다. 하나라도 어긋나면 409 다 —
     * lease 가 만료돼 다른 worker 에게 넘어간 뒤 옛 worker 가 결과를 덮어쓰는 것을 막는다.
     *
     * <p>행을 잠근 뒤에 확인한다. 잠그지 않으면 같은 작업에 대한 heartbeat·fail·회수가 동시에
     * 들어왔을 때 각자 옛 상태를 읽고 쓴 뒤 나중 커밋이 앞의 전이를 덮어쓴다.
     */
    private GenerationJob requireLeased(String workerId, String leaseToken, UUID jobId) {
        GenerationJob job = jobs.findByIdForUpdate(jobId).orElseThrow(ApiV1Exception::notFound);
        verifyLease(job, workerId, leaseToken);
        return job;
    }

    private static void verifyLease(GenerationJob job, String workerId, String leaseToken) {
        UUID jobId = job.getId();
        if (leaseToken == null || leaseToken.isBlank()
                || !job.matchesLease(workerId, LeaseTokens.hash(leaseToken), Instant.now())) {
            throw ApiV1Exception.detailed(ErrorCode.LEASE_INVALID,
                    "이 작업의 임대 정보가 아닙니다. 작업을 놓아 주세요.",
                    "jobId", jobId, "status", job.getStatus().name());
        }
    }

    /** 결과 파일은 claim 때 서버가 만들어 둔 행이어야 한다. worker 가 임의 파일 id 를 끼워 넣지 못한다. */
    private UploadedFile requireResultFile(GenerationJob job, UUID fileId, FilePurpose purpose) {
        UploadedFile file = files.findById(fileId).orElseThrow(() -> ApiV1Exception.detailed(
                ErrorCode.INVALID_REQUEST, "결과 파일을 찾을 수 없습니다.", "fileId", fileId));
        boolean sameOwner = file.getUploaderPlayer().getId().equals(job.getRequesterPlayer().getId());
        boolean samePurpose = file.getPurpose() == purpose;
        boolean sameJobPath = file.getStorageKey().contains(job.getId().toString());
        if (!sameOwner || !samePurpose || !sameJobPath) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST,
                    "이 작업의 결과 파일이 아닙니다.", "fileId", fileId);
        }
        return file;
    }

    private void markResultFiles(UploadedFile model, UploadedFile thumbnail, byte[] glb, Instant now) {
        if (!model.isFinalized()) {
            model.markClean(MODEL_CONTENT_TYPE, glb.length, sha256(glb), null, null, now);
        }
        if (thumbnail != null && !thumbnail.isFinalized()) {
            storage.head(thumbnail.getStorageKey()).ifPresent(stored -> {
                byte[] bytes = storage.read(thumbnail.getStorageKey(), GLB_READ_LIMIT_BYTES);
                thumbnail.markClean(THUMBNAIL_CONTENT_TYPE, bytes.length, sha256(bytes), null, null, now);
            });
        }
    }

    private String reportJson(GlbValidator.Report report, CompleteRequest request, GenerationJob job) {
        return reportJson(report, request, job, null);
    }

    private String reportJson(GlbValidator.Report report, CompleteRequest request, GenerationJob job, Map<String, Object> capability) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("passed", report.passed());
        body.put("checked", report.checked());
        body.put("failures", report.failures());
        // 서버가 파일에서 직접 잰 값. 나중에 "왜 통과/거부됐나"를 설명하는 근거가 된다.
        body.put("measured", report.measured());
        if (job.getJobType()==com.ssafy.seoulisland.generation.JobType.IMAGE_TO_VEHICLE && quality.allows(job.getRequesterPlayer().getId())) {
            Object warnings;
            try { warnings = quality.forJob(job, report); }
            catch (RuntimeException ignored) { warnings = com.ssafy.seoulisland.vehicle.VehicleQualityWarnings.unavailable(job.getGenerationMode()); }
            if (warnings != null) body.put("qualityWarnings", warnings);
        }
        // 서버가 파일에서 직접 확인한 외형 편집 능력. 저장할 때 vehicle_instances 로 그대로 옮긴다 (GLB 를 다시 열지 않음).
        body.put("appearanceCapability", capability != null ? capability
                : Map.of("schemaVersion", 1, "primaryPaint", report.primaryPaint(), "visual", report.visual()));
        body.put("reported", Map.of(
                "polygonCount", request.polygonCount(),
                "fileSizeBytes", request.fileSizeBytes(),
                "widthM", request.widthM(),
                "heightM", request.heightM(),
                "lengthM", request.lengthM()));
        // 모델·설정·입력 계보. 나중에 "이 차가 어떻게 만들어졌나"를 설명할 수 있어야 한다.
        // 생성 모드는 서버가 작업에 못 박은 값이 정본이다 (worker 가 다른 값을 적어 보내도 덮어쓴다).
        Map<String, Object> lineage = new LinkedHashMap<>(request.metadata() == null ? Map.of() : request.metadata());
        lineage.put("generationMode", job.getGenerationMode().name());
        lineage.remove("sameSubjectConfirmed");
        if (job.getSameSubjectConfirmed() != null) lineage.put("sameSubjectConfirmed", job.getSameSubjectConfirmed());
        body.put("generationMode", job.getGenerationMode().name());
        body.put("generation", lineage);
        return json.writeValueAsString(body);
    }

    private List<ClaimedInput> inputs(GenerationJob job) {
        List<ClaimedInput> inputs = new ArrayList<>();
        jobInputs.findByGenerationJobIdOrderByViewRole(job.getId()).forEach(input -> {
            UploadedFile file = input.getUploadedFile();
            inputs.add(new ClaimedInput(
                    input.getViewRole(),
                    storage.presignDownload(file.getStorageKey(), workerProperties.getLeaseDuration()).toString(),
                    file.getMimeType(),
                    file.getSizeBytes(),
                    file.getChecksum()));
        });
        return inputs;
    }

    /**
     * 결과물 업로드 티켓.
     *
     * <p>파일 행을 서버가 먼저 만들고 그 키로만 서명한다. worker 는 이 작업 경로 밖으로
     * 한 바이트도 쓸 수 없다 (docs/mvp.md:794).
     */
    private Map<String, UploadTicket> uploadTickets(GenerationJob job) {
        Instant expiresAt = Instant.now().plus(generation.retention());
        UUID modelObjectId = UUID.randomUUID();
        UUID thumbnailObjectId = UUID.randomUUID();

        String modelKey = storage.resultKey(job.getId(), modelObjectId, "glb");
        String thumbnailKey = storage.thumbnailKey(job.getId(), thumbnailObjectId, "png");

        UploadedFile model = files.save(new UploadedFile(job.getRequesterPlayer(),
                FilePurpose.GENERATION_RESULT, modelKey, expiresAt));
        UploadedFile thumbnail = files.save(new UploadedFile(job.getRequesterPlayer(),
                FilePurpose.THUMBNAIL, thumbnailKey, expiresAt));

        Map<String, UploadTicket> tickets = new LinkedHashMap<>();
        tickets.put("model", ticket(model.getId(), storage.presignUpload(modelKey, MODEL_CONTENT_TYPE)));
        tickets.put("thumbnail", ticket(thumbnail.getId(), storage.presignUpload(thumbnailKey, THUMBNAIL_CONTENT_TYPE)));
        // 프로필이 월드 LOD 를 요구하면 자리를 하나 더 준다 (물고기). 차량 템플릿 기준에는 lod 가 없다.
        if (job.getVehicleTemplate() == null && lodSpec(profileLimits.limitConfigFor(job)) != null) {
            String lodKey = storage.resultKey(job.getId(), UUID.randomUUID(), "glb");
            UploadedFile lod = files.save(new UploadedFile(job.getRequesterPlayer(),
                    FilePurpose.GENERATION_RESULT, lodKey, expiresAt));
            tickets.put("lod", ticket(lod.getId(), storage.presignUpload(lodKey, MODEL_CONTENT_TYPE)));
        }
        return tickets;
    }

    private static UploadTicket ticket(UUID fileId, PresignedUpload upload) {
        return new UploadTicket(fileId, upload.url().toString(), upload.method(), upload.requiredHeaders());
    }

    private ClaimedTemplate template(VehicleTemplate template) {
        if (template == null) {
            return null;
        }
        return new ClaimedTemplate(template.getCode(), template.getVersion(),
                tree(template.getLimitConfigJson()));
    }

    /** 월드 LOD 요구 (프로필 {@code lod.count >= 2}). {@code limitConfig} 는 월드 상한으로 바꾼 검사 기준. */
    private record Lod(String limitConfig) {
    }

    private Lod lodSpec(String limitConfigJson) {
        if (limitConfigJson == null || limitConfigJson.isBlank()) {
            return null;
        }
        tools.jackson.databind.JsonNode limits = json.readTree(limitConfigJson);
        tools.jackson.databind.JsonNode lod = limits.path("lod");
        if (lod.path("count").asInt(1) < 2) {
            return null;
        }
        tools.jackson.databind.node.ObjectNode world = (tools.jackson.databind.node.ObjectNode) limits.deepCopy();
        tools.jackson.databind.node.ObjectNode budget = world.get("budget") instanceof tools.jackson.databind.node.ObjectNode existing
                ? existing : world.putObject("budget");
        if (lod.has("worldMaxFileSizeBytes")) {
            budget.put("maxFileSizeBytes", lod.path("worldMaxFileSizeBytes").asLong());
        }
        if (lod.has("worldMaxPolygonCount")) {
            budget.put("maxPolygonCount", lod.path("worldMaxPolygonCount").asLong());
        }
        return new Lod(json.writeValueAsString(world));
    }

    /** 작업의 프로필. worker 가 종류별 후처리를 고르고 같은 기준으로 미리 검사한다. */
    private ClaimedProfile profile(GenerationJob job) {
        if (job.getProfileCode() == null) {
            return null;
        }
        return profiles.findById(job.getProfileCode())
                .map(found -> new ClaimedProfile(found.getCode(), found.getKind().name(),
                        found.getOutputKind().name(), tree(profileLimits.limitConfigFor(job)),
                        tree(found.getInputRulesJson())))
                .orElse(null);
    }

    private ClaimedStyle style(AssetStyleProfile style) {
        return new ClaimedStyle(style.getCode(), style.getVersion(),
                tree(style.getShaderConfigJson()),
                tree(style.getMaterialConfigJson()),
                tree(style.getPaletteConfigJson()));
    }

    /** JSONB 는 문자열이 아니라 JSON 으로 내보낸다. worker 가 두 번 파싱하지 않게. */
    private Object tree(String rawJson) {
        return rawJson == null || rawJson.isBlank() ? json.createObjectNode() : json.readTree(rawJson);
    }

    private static String sha256(byte[] body) {
        try {
            return java.util.HexFormat.of().formatHex(
                    java.security.MessageDigest.getInstance("SHA-256").digest(body));
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 을 쓸 수 없습니다", e);
        }
    }
}
