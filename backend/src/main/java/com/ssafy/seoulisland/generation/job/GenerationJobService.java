package com.ssafy.seoulisland.generation.job;

import com.ssafy.seoulisland.admin.ops.FeatureSwitch;
import com.ssafy.seoulisland.admin.ops.FeatureSwitches;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.analytics.AnalyticsRecorder;
import com.ssafy.seoulisland.analytics.FailureCodes;
import com.ssafy.seoulisland.config.GenerationProperties;
import com.ssafy.seoulisland.economy.BusinessOperation;
import com.ssafy.seoulisland.economy.BusinessOperationRepository;
import com.ssafy.seoulisland.economy.GenerationCharge;
import com.ssafy.seoulisland.economy.GenerationChargeRepository;
import com.ssafy.seoulisland.economy.OperationStatus;
import com.ssafy.seoulisland.generation.AssetStyleProfile;
import com.ssafy.seoulisland.generation.GenerationArtifact;
import com.ssafy.seoulisland.generation.GenerationArtifactRepository;
import com.ssafy.seoulisland.generation.AssetStyleProfileRepository;
import com.ssafy.seoulisland.generation.DefinitionStatus;
import com.ssafy.seoulisland.generation.GeneratedAssetRepository;
import com.ssafy.seoulisland.generation.GenerationJob;
import com.ssafy.seoulisland.generation.GenerationJobInput;
import com.ssafy.seoulisland.generation.GenerationJobInputRepository;
import com.ssafy.seoulisland.generation.GenerationJobRepository;
import com.ssafy.seoulisland.generation.GenerationMode;
import com.ssafy.seoulisland.generation.JobStatus;
import com.ssafy.seoulisland.generation.JobType;
import com.ssafy.seoulisland.generation.UploadedFile;
import com.ssafy.seoulisland.generation.UploadedFileRepository;
import com.ssafy.seoulisland.generation.ValidationStatus;
import com.ssafy.seoulisland.generation.VehicleTemplate;
import com.ssafy.seoulisland.generation.VehicleTemplateRepository;
import com.ssafy.seoulisland.generation.ViewRole;
import com.ssafy.seoulisland.generation.charge.GenerationChargeService;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.ArtifactView;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.ChargeView;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.CreateJobRequest;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.JobAcceptedResponse;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.JobDetailResponse;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.JobInput;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.JobInputView;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.VehicleTemplateView;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.vehiclemodel.VehicleGradeLimits;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.identity.GamePlayerRepository;
import com.ssafy.seoulisland.outbox.OutboxEvent;
import com.ssafy.seoulisland.outbox.OutboxEventRepository;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;
import com.ssafy.seoulisland.vehicle.VehicleAiV2Access;

import tools.jackson.databind.ObjectMapper;

/**
 * 생성 작업 접수·조회·취소·재시도.
 *
 * <p>AI 실행은 여기서 하지 않는다. 작업 행과 outbox 이벤트를 한 트랜잭션으로 남기고
 * `202 Accepted` 로 끝낸다. 실제 생성은 별도 worker 가 가져간다 (docs/mvp.md:454).
 *
 * <p><b>서버가 정하는 값</b>: 차량 템플릿 버전 · 스타일 프로필 버전 · 모델 이름 · 모델 버전 ·
 * 소유자 · 생성 비용. 클라이언트는 "어떤 사진을 어느 방향으로" 와 템플릿 코드까지만 고른다.
 *
 * <p><b>생성 비용</b>(D-26): 접수와 사용자 재생성 때 {@link GenerationChargeService} 가
 * 서버 설정 금액을 즉시 차감하고, 작업이 끝날 때 성공이면 확정·아니면 환불한다.
 * 유료 설정에서는 접수에 {@code Idempotency-Key} 가 필수다 — 코인이 움직이는 명령이기 때문이다.
 */
@Service
public class GenerationJobService {

    /** MVP 3 사용자 생성은 자동차만 만든다. 클라이언트가 고를 수 없다. */
    private static final JobType MVP3_JOB_TYPE = JobType.IMAGE_TO_VEHICLE;

    private static final String DEFAULT_TEMPLATE_CODE = "seoul-car";
    private static final String DEFAULT_STYLE_CODE = "seoul-island";

    /** 시스템 오류로 끝난 작업만 다시 돌릴 수 있다. 사용자가 취소했거나 성공한 작업은 아니다. */
    /** 대기열이 가득 찼을 때 다시 오라고 알려 주는 시간(초). worker 한 대가 작업 하나를 끝내는 정도. */
    private static final long QUEUE_FULL_RETRY_AFTER_SECONDS = 30;

    private static final Set<JobStatus> RETRYABLE = EnumSet.of(JobStatus.FAILED, JobStatus.TIMEOUT);

    /** 실패·timeout 결과를 차고에 다시 띄워 주는 기간. 그보다 오래된 실패는 새로 그리면 된다. */
    static final Duration RECOVERABLE_FAILURE_WINDOW = Duration.ofHours(24);

    static final String OPERATION_TYPE = "VEHICLE_GENERATION";

    private final GenerationJobRepository jobs;
    private final GenerationJobInputRepository jobInputs;
    private final UploadedFileRepository files;
    private final VehicleTemplateRepository templates;
    private final AssetStyleProfileRepository styles;
    private final GamePlayerRepository players;
    private final OutboxEventRepository outbox;
    private final GenerationArtifactRepository artifacts;
    private final GeneratedAssetRepository savedAssets;
    private final ObjectStorage storage;
    private final ObjectMapper json;
    private final GenerationProperties generation;
    private final StorageProperties storageProperties;
    private final AnalyticsRecorder analytics;
    private final GenerationChargeService billing;
    private final GenerationChargeRepository charges;
    private final BusinessOperationRepository operations;
    private final VehicleGradeLimits gradeLimits;
    private final VehicleAiV2Access v2Access;
    private final com.ssafy.seoulisland.vehicle.VehicleQualityWarnings quality;
    private final com.ssafy.seoulisland.generation.worker.VehicleWorkerReadiness readiness;
    /** 운영 기능 스위치. 없으면(직접 만든 테스트) 늘 켜짐 */
    private FeatureSwitches switches;

    /** 그림 모드 미리 만든 차 (1116). 없으면(테스트 조립) 예전처럼 worker */
    private com.ssafy.seoulisland.generation.worker.VehiclePresetGeneration presets;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void presets(com.ssafy.seoulisland.generation.worker.VehiclePresetGeneration presets) {
        this.presets = presets;
    }

    private boolean serverMade(GenerationMode mode) {
        return presets != null && presets.applies(mode);
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void switches(FeatureSwitches switches) {
        this.switches = switches;
    }

    public GenerationJobService(GenerationJobRepository jobs, GenerationJobInputRepository jobInputs,
            UploadedFileRepository files, VehicleTemplateRepository templates,
            AssetStyleProfileRepository styles, GamePlayerRepository players,
            OutboxEventRepository outbox, GenerationArtifactRepository artifacts,
            GeneratedAssetRepository savedAssets, ObjectStorage storage, ObjectMapper json,
            GenerationProperties generation, StorageProperties storageProperties,
            AnalyticsRecorder analytics,
            GenerationChargeService billing, GenerationChargeRepository charges,
            BusinessOperationRepository operations, VehicleGradeLimits gradeLimits,
            VehicleAiV2Access v2Access, com.ssafy.seoulisland.vehicle.VehicleQualityWarnings quality,
            com.ssafy.seoulisland.generation.worker.VehicleWorkerReadiness readiness) {
        this.readiness=readiness;
        this.gradeLimits = gradeLimits;
        this.v2Access = v2Access;
        this.quality = quality;
        this.jobs = jobs;
        this.jobInputs = jobInputs;
        this.files = files;
        this.templates = templates;
        this.styles = styles;
        this.players = players;
        this.outbox = outbox;
        this.artifacts = artifacts;
        this.savedAssets = savedAssets;
        this.storage = storage;
        this.json = json;
        this.generation = generation;
        this.storageProperties = storageProperties;
        this.analytics = analytics;
        this.billing = billing;
        this.charges = charges;
        this.operations = operations;
    }

    // --- 생성 --------------------------------------------------------------

    /**
     * 접수.
     *
     * <p>지갑(플레이어 행)을 <b>가장 먼저</b> 잠근다. 같은 사용자의 접수 요청이 여기서 줄을 서므로
     * 멱등성 키 조회·동시 작업 수·잔액 검사가 모두 앞 요청의 커밋 결과를 보고 판단한다.
     * 무료 설정에서도 같은 순서를 지켜 동작 차이를 없앤다.
     *
     * @param idempotencyKey 유료 설정이면 필수. 같은 키 + 같은 본문이면 처음 응답을 그대로 돌려주고
     *                       코인은 다시 빠지지 않는다.
     */
    @Transactional
    public JobAcceptedResponse create(UUID playerId, CreateJobRequest request, String idempotencyKey) {
        List<JobInput> inputs = request.inputs();
        validateViewSet(inputs);
        // 모드는 코인 · 잠금보다 먼저 본다: 모르는 값은 400, 베타 대상이 아닌데 V2 모드면 403 (화면에서 숨긴 것과 별개로 서버가 막는다)
        GenerationMode mode = resolveMode(playerId, request.mode());
        Boolean confirmedSubject = request.subjectConfirmation();
        if (generation.paid() && idempotencyKey == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST,
                    "코인이 드는 요청이라 Idempotency-Key 헤더가 필요합니다.");
        }

        GamePlayer requester = players.findByIdForUpdate(playerId).orElseThrow(ApiV1Exception::notFound);
        String requestHash = idempotencyKey == null ? null : hash(canonical(request));
        if (idempotencyKey != null) {
            Optional<JobAcceptedResponse> replayed = replay(playerId, idempotencyKey, requestHash);
            if (replayed.isPresent()) {
                return replayed.get();
            }
        }

        // 운영 기능 스위치 (9번 2-d): 꺼지면 새 접수만 503 FEATURE_DISABLED. 같은 키 재전송(위)은 처음 응답 그대로
        if (switches != null) {
            switches.require(FeatureSwitch.GENERATION_SUBMIT);
        }
        List<UploadedFile> sources = loadOwnedCleanFiles(playerId, inputs);
        // New multiview V2 requests require an explicit user declaration. This
        // is after idempotent replay so old successful requests remain replayable.
        if (mode != GenerationMode.LEGACY && inputs.size() > 1 && !Boolean.TRUE.equals(confirmedSubject)) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "두 입력이 같은 탈것의 다른 모습인지 확인해 주세요. 자동으로 같은 대상을 판별하지 않습니다.");
        }

        // 미리 만든 차는 GPU worker 가 필요 없다
        if (!serverMade(mode)) readiness.require(mode);
        enforceActiveJobLimit(playerId);
        enforceDailyLimit(playerId);
        billing.requireAffordable(requester);
        // 만든 차는 일반 등급으로 저장된다 — 일반 칸이 가득이면 돈을 받기 전에 알려 준다 (저장 때 다시 확인)
        requireCommonRoom(playerId);
        enforceQueueCapacity();

        VehicleTemplate template = resolveTemplate(request.vehicleTemplateCode());
        AssetStyleProfile style = styles
                .findFirstByCodeAndStatusOrderByVersionDesc(DEFAULT_STYLE_CODE, DefinitionStatus.ACTIVE)
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.INCOMPATIBLE_TEMPLATE,
                        "사용할 수 있는 스타일 프로필이 없습니다."));

        BusinessOperation operation = idempotencyKey == null
                ? null
                : startOperation(requester, idempotencyKey, requestHash);

        GenerationJob job = new GenerationJob(requester, MVP3_JOB_TYPE, template, style,
                generation.modelName(), generation.modelVersion(), operation).withGenerationMode(mode)
                .withSameSubjectConfirmation(confirmedSubject);
        job.admitToProtocol(com.ssafy.seoulisland.generation.worker.VehicleWorkerReadiness.PROTOCOL);
        saveJob(job);
        Optional<GenerationCharge> charge = billing.hold(requester, job, operation);

        Map<UUID, UploadedFile> byId = index(sources);
        for (JobInput input : inputs) {
            jobInputs.save(new GenerationJobInput(job, byId.get(input.fileId()), input.viewRole()));
        }
        if (serverMade(mode)) presets.start(job); // 서버가 맡음: 대기열 알림 없음 (worker 가 집지 않는다)
        else publishQueued(job);

        JobAcceptedResponse response = accepted(job, charge, requester);
        if (operation != null) {
            operation.commit(202, json.writeValueAsString(response), Instant.now());
        }
        return response;
    }

    // --- 조회 --------------------------------------------------------------

    @Transactional(readOnly = true)
    public JobDetailResponse get(UUID playerId, UUID jobId) {
        // 폴링 경로라 쿼리 수를 줄인다: 작업+템플릿 1번, 입력+파일 1번, artifact+파일 1번.
        return detail(jobs.findOwnForView(jobId, playerId).orElseThrow(ApiV1Exception::notFound));
    }

    /**
     * 차고를 다시 열었을 때 이어서 보여 줄 내 작업.
     *
     * <ol>
     *   <li>진행 중 작업이 있으면 그것 (1인 1건).</li>
     *   <li>없으면 <b>가장 최근에 끝난</b> 작업 1건만 본다. 그것이 저장하지 않은 성공 결과이거나
     *       {@link #RECOVERABLE_FAILURE_WINDOW} 안의 FAILED·TIMEOUT 이면 돌려준다.</li>
     * </ol>
     *
     * <p>가장 최근 결과가 이미 저장했거나 취소한 작업이면 아무것도 돌려주지 않는다. 더 오래된
     * 실패를 거슬러 올라가 찾지 않는 이유: 사용자가 이미 다음 걸음으로 넘어간 뒤에 지난 실패가
     * 다시 튀어나오면 안 된다. 조회는 항상 본인 작업으로 좁힌다.
     */
    @Transactional(readOnly = true)
    public Optional<JobDetailResponse> recoverable(UUID playerId) {
        Optional<GenerationJob> active = jobs
                .findFirstByRequesterPlayerIdAndJobTypeAndStatusInOrderByCreatedAtDesc(
                        playerId, MVP3_JOB_TYPE, activeStatuses());
        if (active.isPresent()) {
            return active.map(this::detail);
        }
        Instant now = Instant.now();
        return jobs.findFirstByRequesterPlayerIdAndJobTypeAndFinishedAtIsNotNullOrderByFinishedAtDescIdDesc(
                        playerId, MVP3_JOB_TYPE)
                .filter(job -> isRecoverableResult(job, now))
                .map(this::detail);
    }

    private boolean isRecoverableResult(GenerationJob job, Instant now) {
        return switch (job.getStatus()) {
            case SUCCEEDED -> !savedAssets.existsByGenerationJobId(job.getId())
                    && artifacts.findByGenerationJobId(job.getId())
                            .filter(artifact -> artifact.getValidationStatus() == ValidationStatus.PASSED)
                            .filter(artifact -> artifact.getModelFile().isAvailable())
                            .filter(artifact -> artifact.getExpiresAt() == null || artifact.getExpiresAt().isAfter(now))
                            .isPresent();
            case FAILED, TIMEOUT -> job.getFinishedAt().isAfter(now.minus(RECOVERABLE_FAILURE_WINDOW));
            default -> false;
        };
    }

    private JobDetailResponse detail(GenerationJob job) {
        UUID jobId = job.getId();
        List<JobInputView> inputs = jobInputs.findWithFilesByJobId(jobId).stream()
                .map(input -> new JobInputView(input.getUploadedFile().getId(), input.getViewRole(), inputPreview(input.getUploadedFile())))
                .toList();
        return new JobDetailResponse(
                job.getId(),
                job.getStatus(),
                job.getProgressPercent(),
                job.getErrorCode(),
                job.getErrorMessage(),
                job.getAttemptCount(),
                job.getUserRetryCount(),
                job.cancelRequested(),
                new VehicleTemplateView(job.getVehicleTemplate().getCode(), job.getVehicleTemplate().getVersion()),
                job.getModelName(),
                job.getModelVersion(),
                inputs,
                job.getCreatedAt(),
                job.getStartedAt(),
                job.getFinishedAt(),
                artifacts.findWithFilesByJobId(jobId).map(this::toArtifactView).orElse(null),
                charges.findFirstByGenerationJobIdOrderByChargeSeqDesc(jobId)
                        .map(GenerationJobService::toChargeView).orElse(null),
                job.getGenerationMode(), job.getSameSubjectConfirmed());
    }

    private static ChargeView toChargeView(GenerationCharge charge) {
        return new ChargeView(charge.getAmount(), charge.getStatus(), charge.getChargeSeq(),
                charge.getCreatedAt(), charge.getSettledAt());
    }

    /**
     * 검사 결과 + 미리보기.
     *
     * <p>미리보기 URL 은 <b>검사를 통과한 결과에만</b> 발급한다. 통과하지 못한 파일은
     * 주소를 아는 것만으로도 열 수 있으면 안 된다 (docs/mvp.md:973).
     * 저장 키는 응답에 넣지 않고, 수명이 짧은 signed URL 만 내보낸다.
     */
    private ArtifactView toArtifactView(GenerationArtifact artifact) {
        // 보존 기간이 지나 실제 파일을 지운 뒤에는 URL 을 주지 않는다. 서명은 멀쩡한데
        // 열면 404 가 나는 주소를 쥐여 주면 클라이언트가 원인을 알 수 없다.
        boolean passed = artifact.getValidationStatus() == ValidationStatus.PASSED
                && artifact.getModelFile().isAvailable();
        Instant previewExpiresAt = passed ? Instant.now().plus(storageProperties.previewUrlTtl()) : null;
        String modelUrl = passed
                ? storage.presignDownload(artifact.getModelFile().getStorageKey(),
                        storageProperties.previewUrlTtl()).toString()
                : null;
        String thumbnailUrl = passed && artifact.getThumbnailFile() != null
                && artifact.getThumbnailFile().isAvailable()
                ? storage.presignDownload(artifact.getThumbnailFile().getStorageKey(),
                        storageProperties.previewUrlTtl()).toString()
                : null;
        return new ArtifactView(
                artifact.getValidationStatus(),
                artifact.getPolygonCount(),
                artifact.getFileSizeBytes(),
                artifact.getWidthM(),
                artifact.getHeightM(),
                artifact.getLengthM(),
                artifact.getGenerationJob().getJobType()==MVP3_JOB_TYPE
                    ? quality.forViewer(artifact.getValidationReportJson(), artifact.getGenerationJob().getRequesterPlayer().getId(), artifact.getGenerationJob().getGenerationMode())
                    : readTree(artifact.getValidationReportJson()),
                modelUrl,
                thumbnailUrl,
                previewExpiresAt,
                artifact.getExpiresAt());
    }

    /** 입력 그림 미리보기 (detail 은 주인 조회에서만 부른다). 보존 기간이 지나 지운 파일은 주소를 주지 않는다 */
    private String inputPreview(UploadedFile file) {
        return file.isAvailable()
                ? storage.presignDownload(file.getStorageKey(), storageProperties.previewUrlTtl()).toString()
                : null;
    }

    private Object readTree(String rawJson) {
        return rawJson == null || rawJson.isBlank() ? json.createObjectNode() : json.readTree(rawJson);
    }

    // --- 취소 --------------------------------------------------------------

    /**
     * 취소.
     *
     * <p>아직 아무도 집어가지 않은 QUEUED 는 즉시 끝낸다. 이미 worker 가 돌리고 있으면
     * 중간에 죽일 수 없으므로 취소 <b>요청</b>만 적어 두고, worker 가 heartbeat 응답에서
     * 이를 보고 스스로 멈춘다 (docs/mvp.md:792).
     *
     * <p>즉시 끝난 작업은 같은 트랜잭션에서 생성 비용을 환불한다. 실행 중이던 작업은 worker 가
     * 멈춘 뒤 임대 회수({@code GenerationJobRecovery})가 CANCELLED 로 끝내면서 환불한다.
     */
    @Transactional
    public void cancel(UUID playerId, UUID jobId) {
        GenerationJob job = requireOwnJobForUpdate(playerId, jobId);
        if (job.isTerminal()) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "이미 끝난 작업은 취소할 수 없습니다.",
                    "jobId", jobId, "status", job.getStatus().name());
        }
        Instant now = Instant.now();
        if (job.getStatus() == JobStatus.QUEUED) {
            job.cancel(now);
            // 사용자가 기다리다 그만둔 것도 이탈이다. 실행 중 취소는 worker 보고 때 남는다.
            analytics.generationFailed(job, FailureCodes.CANCELLED);
            billing.settle(job);
        } else {
            job.requestCancel(now);
        }
    }

    // --- 재시도 ------------------------------------------------------------

    /**
     * 사용자 재생성. 새 시도이므로 비용을 다시 받는다 (앞 시도는 실패 때 이미 환불됐다).
     *
     * <p>작업 행을 먼저 잠근다. 같은 작업에 재시도 두 번이 동시에 들어와도 두 번째는 앞의
     * 커밋 뒤 QUEUED 상태를 보고 거절되므로 두 번 차감되지 않는다.
     */
    @Transactional
    public JobAcceptedResponse retry(UUID playerId, UUID jobId) {
        GenerationJob job = requireOwnJobForUpdate(playerId, jobId);
        if (!RETRYABLE.contains(job.getStatus())) {
            throw ApiV1Exception.detailed(ErrorCode.JOB_NOT_RETRYABLE,
                    "시스템 오류로 끝난 작업만 다시 시도할 수 있습니다.",
                    "jobId", jobId, "status", job.getStatus().name());
        }
        if (job.getUserRetryCount() >= generation.maxUserRetries()) {
            throw ApiV1Exception.detailed(ErrorCode.GENERATION_LIMIT_EXCEEDED,
                    "다시 만들기 횟수를 모두 썼습니다.",
                    "userRetryCount", job.getUserRetryCount(),
                    "maxUserRetries", generation.maxUserRetries());
        }
        if(switches!=null) switches.require(FeatureSwitch.GENERATION_SUBMIT);
        if (!serverMade(job.getGenerationMode())) readiness.require(job.getGenerationMode());
        enforceActiveJobLimit(playerId);
        GamePlayer wallet = players.findByIdForUpdate(playerId).orElseThrow(ApiV1Exception::notFound);
        billing.requireAffordable(wallet);
        requireCommonRoom(playerId);
        enforceQueueCapacity();

        job.requeueForUserRetry(Instant.now());
        job.admitToProtocol(com.ssafy.seoulisland.generation.worker.VehicleWorkerReadiness.PROTOCOL);
        flushJob();
        Optional<GenerationCharge> charge = billing.hold(wallet, job, null);
        if (serverMade(job.getGenerationMode())) presets.start(job);
        else publishQueued(job);
        return accepted(job, charge, wallet);
    }

    // --- 검증 --------------------------------------------------------------

    /**
     * 요청 모드 해석. 비우면 LEGACY (기존 클라이언트 · 비베타 화면).
     * 베타 모드는 {@link VehicleAiV2Access} 가 허용한 플레이어만 — 꺼졌거나 목록에 없으면 403.
     * 재시도는 이 검사를 다시 하지 않는다: 이미 받은 작업은 원래 모드를 지킨다 (롤백해도 만들던 차는 끝낸다).
     */
    private GenerationMode resolveMode(UUID playerId, String requested) {
        GenerationMode mode = GenerationMode.parse(requested)
                .orElseThrow(() -> ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST,
                        "알 수 없는 생성 모드입니다.", "allowedModes",
                        Arrays.stream(GenerationMode.values()).map(Enum::name).toList()));
        if (mode.isV2() && !v2Access.allows(playerId)) {
            throw ApiV1Exception.detailed(ErrorCode.GENERATION_MODE_NOT_ALLOWED,
                    ErrorCode.GENERATION_MODE_NOT_ALLOWED.defaultMessage(), "mode", mode.name());
        }
        return mode;
    }

    /** FRONT 정확히 1장, 방향 중복 금지, 같은 파일 두 번 금지. */
    private void requireCommonRoom(UUID playerId) {
        VehicleGradeLimits.Full full = gradeLimits.check(playerId, VehicleGradeLimits.COMMON, null, null);
        if (full != null) {
            throw ApiV1Exception.detailed(ErrorCode.VEHICLE_GRADE_LIMIT, full.message(),
                    "grade", full.grade(), "gradeName", full.gradeName(), "count", full.count(), "limit", full.limit());
        }
    }

    private void validateViewSet(List<JobInput> inputs) {
        Set<ViewRole> roles = new LinkedHashSet<>();
        Set<UUID> fileIds = new LinkedHashSet<>();
        for (JobInput input : inputs) {
            if (!roles.add(input.viewRole())) {
                throw ApiV1Exception.detailed(ErrorCode.INVALID_VIEW_SET,
                        "같은 방향 사진을 두 번 넣을 수 없습니다.",
                        "duplicatedViewRole", input.viewRole().name());
            }
            if (!fileIds.add(input.fileId())) {
                throw ApiV1Exception.detailed(ErrorCode.INVALID_VIEW_SET,
                        "같은 사진을 두 방향에 쓸 수 없습니다.",
                        "duplicatedFileId", input.fileId());
            }
        }
        if (!roles.contains(ViewRole.FRONT)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_VIEW_SET,
                    "정면(FRONT) 사진 1장은 반드시 필요합니다.",
                    "received", roles.stream().map(Enum::name).toList());
        }
    }

    /**
     * 입력 이미지를 소유자 범위로만 읽고 CLEAN 인지 확인한다.
     *
     * <p>남의 파일은 "없는 파일"과 같은 응답을 준다. 404 와 403 을 나누면 파일 id 를 바꿔 가며
     * 남의 파일 존재 여부를 알아낼 수 있다.
     */
    private List<UploadedFile> loadOwnedCleanFiles(UUID playerId, List<JobInput> inputs) {
        List<UUID> requested = inputs.stream().map(JobInput::fileId).toList();
        List<UploadedFile> found = files.findByIdInAndUploaderPlayerId(requested, playerId);
        if (found.size() != requested.size()) {
            throw ApiV1Exception.notFound();
        }
        List<UUID> notClean = found.stream().filter(file -> !file.isClean())
                .map(UploadedFile::getId).toList();
        if (!notClean.isEmpty()) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "검사를 통과한 사진만 쓸 수 있습니다. 업로드를 먼저 끝내 주세요.",
                    "notCleanFileIds", notClean);
        }
        Instant now = Instant.now();
        List<UUID> expired = found.stream()
                .filter(file -> file.getExpiresAt() != null && file.getExpiresAt().isBefore(now))
                .map(UploadedFile::getId).toList();
        if (!expired.isEmpty()) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "보존 기간이 지난 사진입니다. 다시 올려 주세요.",
                    "expiredFileIds", expired);
        }
        return found;
    }

    /**
     * 사용자당 실행 중 작업 수 제한 (docs/mvp.md:454).
     *
     * <p>여기서 세는 것만으로는 동시에 들어온 두 요청을 막지 못한다. 최종 방어선은
     * {@code uq_generation_job_active_requester} 부분 유일 인덱스이고,
     * 그 위반을 {@link #saveJob}·{@link #flushJob} 이 같은 429 로 바꿔 준다.
     */
    private void enforceActiveJobLimit(UUID playerId) {
        long active = jobs.countByRequesterPlayerIdAndJobTypeAndStatusIn(playerId, MVP3_JOB_TYPE, activeStatuses());
        if (active >= generation.maxActiveJobsPerPlayer()) {
            throw ApiV1Exception.detailed(ErrorCode.GENERATION_LIMIT_EXCEEDED,
                    "진행 중인 생성 작업이 끝난 뒤에 다시 요청해 주세요.",
                    "activeJobs", active,
                    "maxActiveJobsPerPlayer", generation.maxActiveJobsPerPlayer());
        }
    }

    private void enforceDailyLimit(UUID playerId) {
        Instant since = Instant.now().minus(1, ChronoUnit.DAYS);
        long today = jobs.countByRequesterPlayerIdAndJobTypeAndCreatedAtAfter(playerId, MVP3_JOB_TYPE, since);
        if (today >= generation.dailyJobLimit()) {
            throw ApiV1Exception.detailed(ErrorCode.GENERATION_LIMIT_EXCEEDED,
                    "하루에 만들 수 있는 횟수를 모두 썼습니다.",
                    "jobsLast24h", today,
                    "dailyJobLimit", generation.dailyJobLimit());
        }
    }

    /**
     * 서버 전체 대기열 상한 (backpressure).
     *
     * <p>worker 처리량보다 빨리 요청이 들어오면 대기열이 끝없이 길어진다. 그러면 모두가 오래
     * 기다리다 lease·재시도 예산을 함께 태운다. 상한을 넘으면 접수하지 않고 503 + Retry-After 로
     * 돌려보낸다. 개수만 세므로 정확히 상한에서 멈추지는 않는다(동시에 들어온 몇 건은 넘을 수 있다).
     * 목적이 "무한정 쌓이지 않게"라서 그 정도 오차는 받아들인다.
     */
    private void enforceQueueCapacity() {
        long queued = jobs.countQueuedForGpu();
        if (queued >= generation.maxQueueDepth()) {
            throw ApiV1Exception.detailed(ErrorCode.GENERATION_QUEUE_FULL,
                    ErrorCode.GENERATION_QUEUE_FULL.defaultMessage(),
                    "retryAfterSeconds", QUEUE_FULL_RETRY_AFTER_SECONDS,
                    "retryable", true);
        }
    }

    private VehicleTemplate resolveTemplate(String requestedCode) {
        String code = requestedCode == null || requestedCode.isBlank()
                ? DEFAULT_TEMPLATE_CODE
                : requestedCode.trim();
        return templates.findFirstByCodeAndStatusOrderByVersionDesc(code, DefinitionStatus.ACTIVE)
                .orElseThrow(() -> ApiV1Exception.detailed(ErrorCode.INCOMPATIBLE_TEMPLATE,
                        "쓸 수 있는 차량 템플릿이 아닙니다.",
                        "vehicleTemplateCode", code));
    }

    // --- 저장 보조 ----------------------------------------------------------

    private void saveJob(GenerationJob job) {
        try {
            jobs.saveAndFlush(job);
        } catch (DataIntegrityViolationException e) {
            throw concurrentJobLimit(e);
        }
    }

    private void flushJob() {
        try {
            jobs.flush();
        } catch (DataIntegrityViolationException e) {
            throw concurrentJobLimit(e);
        }
    }

    /** 부분 유일 인덱스 위반은 "동시에 두 개를 만들려 했다"는 뜻이다. */
    private ApiV1Exception concurrentJobLimit(DataIntegrityViolationException e) {
        String message = String.valueOf(e.getMostSpecificCause().getMessage());
        if (message.contains("uq_generation_job_active_requester")) {
            return ApiV1Exception.of(ErrorCode.GENERATION_LIMIT_EXCEEDED,
                    "진행 중인 생성 작업이 끝난 뒤에 다시 요청해 주세요.");
        }
        throw e;
    }

    private void publishQueued(GenerationJob job) {
        outbox.save(new OutboxEvent(null, "GENERATION_JOB_QUEUED", "GENERATION_JOB", job.getId(),
                """
                {"jobId":"%s","jobType":"%s","modelName":"%s","modelVersion":"%s","generationMode":"%s"}"""
                        .formatted(job.getId(), job.getJobType(), job.getModelName(), job.getModelVersion(),
                                job.getGenerationMode())));
    }

    /** 상태를 바꾸고 코인을 움직이는 경로용. 잠근 뒤 소유자를 확인하고, 남의 작업은 없는 것처럼 답한다. */
    private GenerationJob requireOwnJobForUpdate(UUID playerId, UUID jobId) {
        return jobs.findByIdForUpdate(jobId)
                .filter(found -> found.getRequesterPlayer().getId().equals(playerId))
                // 운영자 미리 만들기(물고기 등)는 사용자 차고 API 로 건드리지 않는다
                .filter(found -> found.getJobType() == MVP3_JOB_TYPE)
                .orElseThrow(ApiV1Exception::notFound);
    }

    private static JobAcceptedResponse accepted(GenerationJob job, Optional<GenerationCharge> charge,
            GamePlayer wallet) {
        return new JobAcceptedResponse(job.getId(), job.getStatus(),
                job.getAttemptCount(), job.getUserRetryCount(), job.getCreatedAt(),
                charge.map(GenerationCharge::getAmount).orElse(0L), wallet.getCoinBalance(),
                job.getGenerationMode());
    }

    // --- 멱등성 -------------------------------------------------------------

    /**
     * 같은 키로 다시 들어온 접수 요청 처리 ({@code SaveService} 와 같은 규칙).
     *
     * <p>같은 키 + 같은 본문이면 처음 응답을 그대로 돌려준다 — 작업도 비용도 새로 생기지 않는다.
     * 같은 키 + 다른 본문이면 409 다.
     */
    private Optional<JobAcceptedResponse> replay(UUID playerId, String idempotencyKey, String requestHash) {
        Optional<BusinessOperation> existing = operations
                .findByActorPlayerIdAndOperationTypeAndIdempotencyKey(playerId, OPERATION_TYPE, idempotencyKey);
        if (existing.isEmpty()) {
            return Optional.empty();
        }
        BusinessOperation operation = existing.get();
        if (!operation.matchesRequestHash(requestHash)) {
            throw ApiV1Exception.detailed(ErrorCode.IDEMPOTENCY_KEY_REUSED,
                    "같은 키로 다른 요청을 보냈습니다.", "idempotencyKey", idempotencyKey);
        }
        if (operation.getStatus() == OperationStatus.COMMITTED && operation.getResponseBodyJson() != null) {
            return Optional.of(json.readValue(operation.getResponseBodyJson(), JobAcceptedResponse.class));
        }
        throw ApiV1Exception.detailed(ErrorCode.ASSET_BUSY,
                "같은 요청이 처리 중입니다. 잠시 뒤 상태를 다시 확인해 주세요.",
                "idempotencyKey", idempotencyKey);
    }

    private BusinessOperation startOperation(GamePlayer actor, String idempotencyKey, String requestHash) {
        try {
            return operations.saveAndFlush(
                    new BusinessOperation(actor, OPERATION_TYPE, idempotencyKey, requestHash));
        } catch (DataIntegrityViolationException e) {
            throw ApiV1Exception.detailed(ErrorCode.ASSET_BUSY,
                    "같은 요청이 처리 중입니다. 잠시 뒤 상태를 다시 확인해 주세요.",
                    "idempotencyKey", idempotencyKey);
        }
    }

    /**
     * 요청 본문의 정규형. 입력 순서가 달라도 같은 요청으로 본다.
     * 템플릿 코드는 서버가 해석하는 방식({@link #resolveTemplate})과 똑같이 기본값을 채운다.
     * LEGACY 는 모드를 붙이지 않는다 — 모드가 생기기 전에 남긴 키와 같은 해시가 나와야 재전송이 그대로 맞는다.
     */
    private static String canonical(CreateJobRequest request) {
        GenerationMode mode = GenerationMode.parse(request.mode()).orElse(GenerationMode.LEGACY);
        String template = request.vehicleTemplateCode() == null || request.vehicleTemplateCode().isBlank()
                ? DEFAULT_TEMPLATE_CODE
                : request.vehicleTemplateCode().trim();
        String inputs = request.inputs().stream()
                .sorted(Comparator.comparing((JobInput input) -> input.viewRole().name()))
                .map(input -> input.viewRole().name() + ":" + input.fileId())
                .collect(Collectors.joining(","));
        String base = "template=" + template + ";inputs=" + inputs;
        String canonical = mode == GenerationMode.LEGACY ? base : base + ";mode=" + mode.name();
        return request.subjectConfirmation() == null ? canonical : canonical + ";sameSubject=" + request.subjectConfirmation();
    }

    private static String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 을 쓸 수 없습니다", e);
        }
    }

    private static List<JobStatus> activeStatuses() {
        List<JobStatus> active = new ArrayList<>();
        for (JobStatus status : JobStatus.values()) {
            if (status.isActive()) {
                active.add(status);
            }
        }
        return active;
    }

    private static Map<UUID, UploadedFile> index(List<UploadedFile> files) {
        return files.stream().collect(Collectors.toMap(UploadedFile::getId, file -> file));
    }
}
