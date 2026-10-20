package com.ssafy.seoulisland.generation.job;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.analytics.AnalyticsRecorder;
import com.ssafy.seoulisland.analytics.FailureCodes;
import com.ssafy.seoulisland.config.GenerationProperties;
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
import com.ssafy.seoulisland.generation.JobStatus;
import com.ssafy.seoulisland.generation.JobType;
import com.ssafy.seoulisland.generation.UploadedFile;
import com.ssafy.seoulisland.generation.UploadedFileRepository;
import com.ssafy.seoulisland.generation.ValidationStatus;
import com.ssafy.seoulisland.generation.VehicleTemplate;
import com.ssafy.seoulisland.generation.VehicleTemplateRepository;
import com.ssafy.seoulisland.generation.ViewRole;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.ArtifactView;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.CreateJobRequest;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.JobAcceptedResponse;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.JobDetailResponse;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.JobInput;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.JobInputView;
import com.ssafy.seoulisland.generation.job.GenerationJobDtos.VehicleTemplateView;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.identity.GamePlayerRepository;
import com.ssafy.seoulisland.outbox.OutboxEvent;
import com.ssafy.seoulisland.outbox.OutboxEventRepository;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;

import tools.jackson.databind.ObjectMapper;

/**
 * 생성 작업 접수·조회·취소·재시도.
 *
 * <p>AI 실행은 여기서 하지 않는다. 작업 행과 outbox 이벤트를 한 트랜잭션으로 남기고
 * `202 Accepted` 로 끝낸다. 실제 생성은 별도 worker 가 가져간다 (docs/mvp.md:454).
 *
 * <p><b>서버가 정하는 값</b>: 차량 템플릿 버전 · 스타일 프로필 버전 · 모델 이름 · 모델 버전 ·
 * 소유자. 클라이언트는 "어떤 사진을 어느 방향으로" 와 템플릿 코드까지만 고른다.
 */
@Service
public class GenerationJobService {

    /** MVP 3 사용자 생성은 자동차만 만든다. 클라이언트가 고를 수 없다. */
    private static final JobType MVP3_JOB_TYPE = JobType.IMAGE_TO_VEHICLE;

    private static final String DEFAULT_TEMPLATE_CODE = "seoul-car";
    private static final String DEFAULT_STYLE_CODE = "seoul-island";

    /** 시스템 오류로 끝난 작업만 다시 돌릴 수 있다. 사용자가 취소했거나 성공한 작업은 아니다. */
    private static final Set<JobStatus> RETRYABLE = EnumSet.of(JobStatus.FAILED, JobStatus.TIMEOUT);

    /** 실패·timeout 결과를 차고에 다시 띄워 주는 기간. 그보다 오래된 실패는 새로 그리면 된다. */
    static final Duration RECOVERABLE_FAILURE_WINDOW = Duration.ofHours(24);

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

    public GenerationJobService(GenerationJobRepository jobs, GenerationJobInputRepository jobInputs,
            UploadedFileRepository files, VehicleTemplateRepository templates,
            AssetStyleProfileRepository styles, GamePlayerRepository players,
            OutboxEventRepository outbox, GenerationArtifactRepository artifacts,
            GeneratedAssetRepository savedAssets, ObjectStorage storage, ObjectMapper json,
            GenerationProperties generation, StorageProperties storageProperties,
            AnalyticsRecorder analytics) {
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
    }

    // --- 생성 --------------------------------------------------------------

    @Transactional
    public JobAcceptedResponse create(UUID playerId, CreateJobRequest request) {
        List<JobInput> inputs = request.inputs();
        validateViewSet(inputs);

        GamePlayer requester = players.findById(playerId).orElseThrow(ApiV1Exception::notFound);
        List<UploadedFile> sources = loadOwnedCleanFiles(playerId, inputs);

        enforceActiveJobLimit(playerId);
        enforceDailyLimit(playerId);

        VehicleTemplate template = resolveTemplate(request.vehicleTemplateCode());
        AssetStyleProfile style = styles
                .findFirstByCodeAndStatusOrderByVersionDesc(DEFAULT_STYLE_CODE, DefinitionStatus.ACTIVE)
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.INCOMPATIBLE_TEMPLATE,
                        "사용할 수 있는 스타일 프로필이 없습니다."));

        GenerationJob job = new GenerationJob(requester, MVP3_JOB_TYPE, template, style,
                generation.modelName(), generation.modelVersion(), null);
        saveJob(job);

        Map<UUID, UploadedFile> byId = index(sources);
        for (JobInput input : inputs) {
            jobInputs.save(new GenerationJobInput(job, byId.get(input.fileId()), input.viewRole()));
        }
        publishQueued(job);

        return accepted(job);
    }

    // --- 조회 --------------------------------------------------------------

    @Transactional(readOnly = true)
    public JobDetailResponse get(UUID playerId, UUID jobId) {
        return detail(requireOwnJob(playerId, jobId));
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
                .findFirstByRequesterPlayerIdAndStatusInOrderByCreatedAtDesc(playerId, activeStatuses());
        if (active.isPresent()) {
            return active.map(this::detail);
        }
        Instant now = Instant.now();
        return jobs.findFirstByRequesterPlayerIdAndFinishedAtIsNotNullOrderByFinishedAtDescIdDesc(playerId)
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
        List<JobInputView> inputs = jobInputs.findByGenerationJobIdOrderByViewRole(jobId).stream()
                .map(input -> new JobInputView(input.getUploadedFile().getId(), input.getViewRole()))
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
                artifacts.findByGenerationJobId(jobId).map(this::toArtifactView).orElse(null));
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
                readTree(artifact.getValidationReportJson()),
                modelUrl,
                thumbnailUrl,
                previewExpiresAt,
                artifact.getExpiresAt());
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
     */
    @Transactional
    public void cancel(UUID playerId, UUID jobId) {
        GenerationJob job = requireOwnJob(playerId, jobId);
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
        } else {
            job.requestCancel(now);
        }
    }

    // --- 재시도 ------------------------------------------------------------

    @Transactional
    public JobAcceptedResponse retry(UUID playerId, UUID jobId) {
        GenerationJob job = requireOwnJob(playerId, jobId);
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
        enforceActiveJobLimit(playerId);

        job.requeueForUserRetry(Instant.now());
        flushJob();
        publishQueued(job);
        return accepted(job);
    }

    // --- 검증 --------------------------------------------------------------

    /** FRONT 정확히 1장, 방향 중복 금지, 같은 파일 두 번 금지. */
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
        long active = jobs.countByRequesterPlayerIdAndStatusIn(playerId, activeStatuses());
        if (active >= generation.maxActiveJobsPerPlayer()) {
            throw ApiV1Exception.detailed(ErrorCode.GENERATION_LIMIT_EXCEEDED,
                    "진행 중인 생성 작업이 끝난 뒤에 다시 요청해 주세요.",
                    "activeJobs", active,
                    "maxActiveJobsPerPlayer", generation.maxActiveJobsPerPlayer());
        }
    }

    private void enforceDailyLimit(UUID playerId) {
        Instant since = Instant.now().minus(1, ChronoUnit.DAYS);
        long today = jobs.countByRequesterPlayerIdAndCreatedAtAfter(playerId, since);
        if (today >= generation.dailyJobLimit()) {
            throw ApiV1Exception.detailed(ErrorCode.GENERATION_LIMIT_EXCEEDED,
                    "하루에 만들 수 있는 횟수를 모두 썼습니다.",
                    "jobsLast24h", today,
                    "dailyJobLimit", generation.dailyJobLimit());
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
                {"jobId":"%s","jobType":"%s","modelName":"%s","modelVersion":"%s"}"""
                        .formatted(job.getId(), job.getJobType(), job.getModelName(), job.getModelVersion())));
    }

    private GenerationJob requireOwnJob(UUID playerId, UUID jobId) {
        return jobs.findByIdAndRequesterPlayerId(jobId, playerId).orElseThrow(ApiV1Exception::notFound);
    }

    private static JobAcceptedResponse accepted(GenerationJob job) {
        return new JobAcceptedResponse(job.getId(), job.getStatus(),
                job.getAttemptCount(), job.getUserRetryCount(), job.getCreatedAt());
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
        return files.stream().collect(java.util.stream.Collectors.toMap(UploadedFile::getId, file -> file));
    }
}
