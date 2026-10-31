package com.ssafy.seoulisland.generation.content;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.config.GenerationProperties;
import com.ssafy.seoulisland.generation.AssetStyleProfile;
import com.ssafy.seoulisland.generation.AssetStyleProfileRepository;
import com.ssafy.seoulisland.generation.DefinitionStatus;
import com.ssafy.seoulisland.generation.FilePurpose;
import com.ssafy.seoulisland.generation.GenerationJob;
import com.ssafy.seoulisland.generation.GenerationJobInput;
import com.ssafy.seoulisland.generation.GenerationJobInputRepository;
import com.ssafy.seoulisland.generation.GenerationJobRepository;
import com.ssafy.seoulisland.generation.GenerationProfile;
import com.ssafy.seoulisland.generation.GenerationProfileRepository;
import com.ssafy.seoulisland.generation.JobType;
import com.ssafy.seoulisland.generation.UploadedFile;
import com.ssafy.seoulisland.generation.UploadedFileRepository;
import com.ssafy.seoulisland.generation.ViewRole;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.identity.GamePlayerRepository;
import com.ssafy.seoulisland.outbox.OutboxEvent;
import com.ssafy.seoulisland.outbox.OutboxEventRepository;
import com.ssafy.seoulisland.storage.ObjectStorage;

/**
 * 운영자 미리 만들기 (8번 2단계 — 물고기 프로필, 7번 도감).
 *
 * <ul>
 *   <li>냥을 쓰지 않는다. 관리자만 만든다 (프로필 creator = OPERATOR).</li>
 *   <li>결과는 콘텐츠 키(어종 코드)에 연결되고, 관리자가 2D · 3D 를 나란히 보고 승인하기 전에는 게임에 나오지 않는다.</li>
 *   <li>체크섬 · 프롬프트 · 2D 모델 · 라이선스 · 3D 모델 버전 · 승인자 · 승인일을 남긴다.</li>
 *   <li>실제 사진은 받지 않는다 — 운영자가 출처(AI_IMAGE · HAND_DRAWN)를 밝혀야 한다.</li>
 * </ul>
 *
 * <p>대기열 · lease · 재시도 · 검사는 차량과 같은 {@code generation_jobs} 경로다. 다른 것은 프로필 데이터뿐이다.
 */
@Service
public class ContentAssetService {

    /** 2D·3D 비교 화면에 주는 미리보기 주소 수명 */
    static final Duration PREVIEW_TTL = Duration.ofMinutes(10);

    /** 게임(도감)에 주는 승인본 주소 수명 */
    static final Duration GAME_URL_TTL = Duration.ofHours(1);

    private static final String DEFAULT_STYLE_CODE = "seoul-island";
    private static final Set<String> SOURCE_KINDS = Set.of("AI_IMAGE", "HAND_DRAWN");
    private static final Set<String> ACTIVE_JOB = Set.of("QUEUED", "PREPROCESSING", "GENERATING", "STYLING",
            "OPTIMIZING", "VALIDATING");

    private final JdbcClient db;
    private final GenerationJobRepository jobs;
    private final GenerationJobInputRepository jobInputs;
    private final GenerationProfileRepository profiles;
    private final AssetStyleProfileRepository styles;
    private final UploadedFileRepository files;
    private final GamePlayerRepository players;
    private final ObjectStorage storage;
    private final GenerationProperties generation;
    private final AdminAuditLog audit;
    private final OutboxEventRepository outbox;

    public ContentAssetService(JdbcClient db, GenerationJobRepository jobs, GenerationJobInputRepository jobInputs,
            GenerationProfileRepository profiles, AssetStyleProfileRepository styles, UploadedFileRepository files,
            GamePlayerRepository players, ObjectStorage storage, GenerationProperties generation,
            AdminAuditLog audit, OutboxEventRepository outbox) {
        this.db = db;
        this.jobs = jobs;
        this.jobInputs = jobInputs;
        this.profiles = profiles;
        this.styles = styles;
        this.files = files;
        this.players = players;
        this.storage = storage;
        this.generation = generation;
        this.audit = audit;
        this.outbox = outbox;
    }

    /** 미리 만들기 요청. {@code extraInputs} 는 LEFT · RIGHT · BACK 같은 보조 그림. */
    public record CreateFishJob(String speciesCode, UUID sourceFileId, List<ExtraInput> extraInputs,
            String sourceKind, String prompt, String promptVersion, String imageModel, String imageModelLicense,
            Long imageSeed, BigDecimal displayLengthM, String reason) {
    }

    public record ExtraInput(UUID fileId, ViewRole viewRole) {
    }

    public record Review(String reason) {
    }

    // --- 만들기 ------------------------------------------------------------

    @Transactional
    public Map<String, Object> createFishJob(UUID adminPlayerId, CreateFishJob request, String requestIp) {
        if (request == null || blank(request.speciesCode()) || request.sourceFileId() == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "어종 코드와 2D 기준 그림이 필요합니다.");
        }
        String sourceKind = request.sourceKind() == null ? "" : request.sourceKind().trim().toUpperCase();
        if (!SOURCE_KINDS.contains(sourceKind)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST,
                    "실제 사진은 쓸 수 없습니다. 2D 기준 그림의 출처를 AI_IMAGE 또는 HAND_DRAWN 으로 밝혀 주세요.",
                    "sourceKind", request.sourceKind());
        }
        if ("AI_IMAGE".equals(sourceKind) && (blank(request.prompt()) || blank(request.imageModel())
                || blank(request.imageModelLicense()))) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST,
                    "AI 로 만든 2D 그림은 프롬프트 · 모델 이름 · 라이선스를 함께 남겨야 합니다.");
        }
        GenerationProfile profile = profiles.findById(GenerationProfile.FISH)
                .filter(GenerationProfile::isEnabled)
                .filter(GenerationProfile::operatorOnly)
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "물고기 프로필이 꺼져 있습니다."));
        String species = request.speciesCode().trim().toUpperCase();
        Map<String, Object> speciesRow = db.sql("SELECT code, name, min_cm, max_cm FROM fish_species WHERE code = ?")
                .param(species).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> ApiV1Exception.detailed(ErrorCode.RESOURCE_NOT_FOUND,
                        "없는 어종 코드입니다.", "speciesCode", species));
        BigDecimal length = request.displayLengthM() != null ? request.displayLengthM()
                : BigDecimal.valueOf(((Number) speciesRow.get("min_cm")).intValue()
                        + ((Number) speciesRow.get("max_cm")).intValue()).divide(BigDecimal.valueOf(200), 3, RoundingMode.HALF_UP);
        if (length.signum() <= 0 || length.compareTo(BigDecimal.valueOf(3)) > 0) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "표시 길이는 0~3m 여야 합니다.", "displayLengthM", length);
        }

        GamePlayer admin = players.findById(adminPlayerId).orElseThrow(ApiV1Exception::notFound);
        UploadedFile source = ownCleanSource(adminPlayerId, request.sourceFileId());
        List<UploadedFile> extras = new ArrayList<>();
        List<ViewRole> roles = new ArrayList<>(List.of(ViewRole.FRONT));
        for (ExtraInput extra : request.extraInputs() == null ? List.<ExtraInput>of() : request.extraInputs()) {
            if (extra == null || extra.fileId() == null || extra.viewRole() == null || roles.contains(extra.viewRole())) {
                throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "보조 그림의 방향이 비었거나 겹칩니다.");
            }
            roles.add(extra.viewRole());
            extras.add(ownCleanSource(adminPlayerId, extra.fileId()));
        }
        AssetStyleProfile style = styles.findFirstByCodeAndStatusOrderByVersionDesc(DEFAULT_STYLE_CODE, DefinitionStatus.ACTIVE)
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.INCOMPATIBLE_TEMPLATE, "사용할 수 있는 스타일 프로필이 없습니다."));

        GenerationJob job = new GenerationJob(admin, JobType.IMAGE_TO_FISH, profile.getCode(), null, style,
                generation.modelName(), generation.modelVersion(), null);
        jobs.saveAndFlush(job);
        jobInputs.save(new GenerationJobInput(job, source, ViewRole.FRONT));
        for (int i = 0; i < extras.size(); i++) {
            jobInputs.save(new GenerationJobInput(job, extras.get(i), roles.get(i + 1)));
        }
        // 미리 만들기 원본은 승인 · 반려까지 남긴다 (7일 정리 대상에서 뺀다)
        source.promoteToPermanent();
        extras.forEach(UploadedFile::promoteToPermanent);

        UUID assetId = UUID.randomUUID();
        db.sql("""
                INSERT INTO generated_content_assets (id, profile_code, content_key, generation_job_id, source_file_id,
                       source_kind, prompt, prompt_version, image_model, image_model_license, image_seed,
                       model_name, model_version, display_length_m, requested_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """)
                .params(assetId, profile.getCode(), species, job.getId(), source.getId(), sourceKind,
                        trimmed(request.prompt(), 2000), trimmed(request.promptVersion(), 40),
                        trimmed(request.imageModel(), 120), trimmed(request.imageModelLicense(), 200),
                        request.imageSeed(), job.getModelName(), job.getModelVersion(), length, adminPlayerId)
                .update();
        outbox.save(new OutboxEvent(null, "GENERATION_JOB_QUEUED", "GENERATION_JOB", job.getId(),
                """
                {"jobId":"%s","jobType":"%s","profile":"%s","modelName":"%s","modelVersion":"%s"}"""
                        .formatted(job.getId(), job.getJobType(), profile.getCode(), job.getModelName(), job.getModelVersion())));
        audit.record(adminPlayerId, "GENERATION_CONTENT_CREATE", "GENERATED_CONTENT_ASSET", assetId,
                blank(request.reason()) ? "물고기 3D 미리 만들기" : request.reason(),
                Map.of("profile", profile.getCode(), "contentKey", species, "jobId", job.getId().toString(),
                        "sourceKind", sourceKind));
        return Map.of("assetId", assetId, "jobId", job.getId(), "status", "GENERATING", "contentKey", species,
                "displayLengthM", length);
    }

    private UploadedFile ownCleanSource(UUID playerId, UUID fileId) {
        UploadedFile file = files.findById(fileId)
                .filter(found -> found.getUploaderPlayer().getId().equals(playerId))
                .filter(found -> found.getPurpose() == FilePurpose.GENERATION_SOURCE)
                .orElseThrow(() -> ApiV1Exception.detailed(ErrorCode.FILE_NOT_OWNED,
                        ErrorCode.FILE_NOT_OWNED.defaultMessage(), "fileId", fileId));
        if (!file.isClean() || !file.isAvailable()) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "업로드를 마친 그림만 쓸 수 있습니다.", "fileId", fileId);
        }
        return file;
    }

    // --- worker 연동 --------------------------------------------------------

    /** claim 응답에 실어 보낼 콘텐츠 정보. 미리 만들기 작업이 아니면 비어 있다. */
    @Transactional(readOnly = true)
    public Optional<Map<String, Object>> claimContext(UUID jobId) {
        return db.sql("""
                SELECT content_key, display_length_m, prompt_version FROM generated_content_assets
                 WHERE generation_job_id = ?
                """).param(jobId).query().listOfRows().stream().findFirst().map(row -> {
                    Map<String, Object> content = new LinkedHashMap<>();
                    content.put("contentKey", row.get("content_key"));
                    content.put("displayLengthM", row.get("display_length_m"));
                    content.put("headHint", "+X");
                    if (row.get("prompt_version") != null) {
                        content.put("promptVersion", row.get("prompt_version"));
                    }
                    return content;
                });
    }

    /**
     * worker 결과를 서버가 검사한 뒤 부른다 (같은 트랜잭션).
     *
     * <p>통과면 PENDING_REVIEW 로 두고 파일을 승인 · 반려까지 남긴다. 실패면 FAILED.
     */
    public void onCompleted(GenerationJob job, boolean passed, UploadedFile model, UploadedFile lod,
            UploadedFile thumbnail) {
        if (passed) {
            model.promoteToPermanent();
            if (lod != null) {
                lod.promoteToPermanent();
            }
            if (thumbnail != null) {
                thumbnail.promoteToPermanent();
            }
        }
        db.sql("""
                UPDATE generated_content_assets
                   SET status = ?, model_file_id = ?, lod_file_id = ?, thumbnail_file_id = ?,
                       model_sha256 = ?, lod_sha256 = ?, model_name = ?, model_version = ?, updated_at = now()
                 WHERE generation_job_id = ? AND status IN ('GENERATING', 'FAILED')
                """)
                .params(passed ? "PENDING_REVIEW" : "FAILED", model.getId(), lod == null ? null : lod.getId(),
                        thumbnail == null ? null : thumbnail.getId(), model.getChecksum(),
                        lod == null ? null : lod.getChecksum(), job.getModelName(), job.getModelVersion(), job.getId())
                .update();
    }

    /** 미리 만들기 작업인가 (worker 경로가 LOD 업로드 · 후처리를 고를 때) */
    @Transactional(readOnly = true)
    public boolean isContentJob(UUID jobId) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM generated_content_assets WHERE generation_job_id = ?)")
                .param(jobId).query(Boolean.class).single();
    }

    // --- 관리자 목록 · 비교 · 승인 -------------------------------------------

    private static final String LIST_SQL = """
            SELECT a.id, a.profile_code, a.content_key, a.status, a.generation_job_id, j.status AS job_status,
                   j.error_code, j.error_message, a.model_sha256, a.lod_sha256, a.prompt_version, a.source_kind,
                   a.image_model, a.model_name, a.model_version, a.display_length_m, a.created_at, a.reviewed_at,
                   rv.nickname AS reviewed_by_nickname, a.review_note
              FROM generated_content_assets a
              JOIN generation_jobs j ON j.id = a.generation_job_id
              LEFT JOIN players rv ON rv.id = a.reviewed_by
            """;

    @Transactional(readOnly = true)
    public List<Map<String, Object>> list(String profileCode, String status, String contentKey) {
        StringBuilder sql = new StringBuilder(LIST_SQL).append(" WHERE 1 = 1");
        List<Object> params = new ArrayList<>();
        if (!blank(profileCode)) {
            sql.append(" AND a.profile_code = ?");
            params.add(profileCode.trim().toUpperCase());
        }
        if (!blank(contentKey)) {
            sql.append(" AND a.content_key = ?");
            params.add(contentKey.trim().toUpperCase());
        }
        sql.append(" ORDER BY a.created_at DESC LIMIT 200");
        List<Map<String, Object>> rows = db.sql(sql.toString()).params(params).query().listOfRows().stream()
                .map(ContentAssetService::view).toList();
        if (blank(status)) {
            return rows;
        }
        String wanted = status.trim().toUpperCase();
        return rows.stream().filter(row -> wanted.equals(row.get("status"))).toList();
    }

    /** 2D · 3D 나란히 비교용 상세 (미리보기 주소 10분). */
    @Transactional(readOnly = true)
    public Map<String, Object> detail(UUID assetId) {
        Map<String, Object> row = db.sql(LIST_SQL + " WHERE a.id = ?").param(assetId).query().listOfRows().stream()
                .findFirst().orElseThrow(ApiV1Exception::notFound);
        Map<String, Object> view = new LinkedHashMap<>(view(row));
        Map<String, Object> raw = db.sql("""
                SELECT a.source_file_id, a.model_file_id, a.lod_file_id, a.thumbnail_file_id, a.prompt,
                       a.image_model_license, a.image_seed
                  FROM generated_content_assets a WHERE a.id = ?
                """).param(assetId).query().singleRow();
        view.put("prompt", raw.get("prompt"));
        view.put("imageModelLicense", raw.get("image_model_license"));
        view.put("imageSeed", raw.get("image_seed"));
        view.put("sourceUrl", url((UUID) raw.get("source_file_id"), PREVIEW_TTL));
        view.put("modelUrl", url((UUID) raw.get("model_file_id"), PREVIEW_TTL));
        view.put("lodUrl", url((UUID) raw.get("lod_file_id"), PREVIEW_TTL));
        view.put("thumbnailUrl", url((UUID) raw.get("thumbnail_file_id"), PREVIEW_TTL));
        return view;
    }

    /** 승인: 같은 키의 이전 승인본은 SUPERSEDED 가 된다. 게임에는 이 순간부터 이것만 나온다. */
    @Transactional
    public Map<String, Object> approve(UUID adminPlayerId, UUID assetId, Review review, String requestIp) {
        Map<String, Object> row = lockAsset(assetId);
        if (!"PENDING_REVIEW".equals(row.get("status"))) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "검사를 통과해 승인을 기다리는 결과만 승인할 수 있습니다.", "status", row.get("status"));
        }
        int superseded = db.sql("""
                UPDATE generated_content_assets SET status = 'SUPERSEDED', updated_at = now()
                 WHERE profile_code = ? AND content_key = ? AND status = 'APPROVED'
                """).params(row.get("profile_code"), row.get("content_key")).update();
        db.sql("""
                UPDATE generated_content_assets
                   SET status = 'APPROVED', reviewed_by = ?, reviewed_at = now(), review_note = ?, updated_at = now()
                 WHERE id = ?
                """).params(adminPlayerId, trimmed(reason(review), 500), assetId).update();
        audit.record(new AdminAuditLog.Entry(adminPlayerId, "GENERATION_CONTENT_APPROVE", "GENERATED_CONTENT_ASSET",
                assetId.toString(), reason(review),
                Map.of("profile", row.get("profile_code"), "contentKey", row.get("content_key"),
                        "modelSha256", String.valueOf(row.get("model_sha256")), "superseded", superseded),
                null, requestIp));
        return Map.of("assetId", assetId, "status", "APPROVED", "superseded", superseded);
    }

    /** 반려: 게임에 나오지 않고, 결과 파일은 보존 기간 뒤 정리된다. */
    @Transactional
    public Map<String, Object> reject(UUID adminPlayerId, UUID assetId, Review review, String requestIp) {
        Map<String, Object> row = lockAsset(assetId);
        if (!"PENDING_REVIEW".equals(row.get("status"))) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "승인을 기다리는 결과만 반려할 수 있습니다.", "status", row.get("status"));
        }
        db.sql("""
                UPDATE generated_content_assets
                   SET status = 'REJECTED', reviewed_by = ?, reviewed_at = now(), review_note = ?, updated_at = now()
                 WHERE id = ?
                """).params(adminPlayerId, trimmed(reason(review), 500), assetId).update();
        Timestamp expires = Timestamp.from(Instant.now().plus(generation.retention()));
        db.sql("""
                UPDATE uploaded_files SET expires_at = ?
                 WHERE id IN (SELECT unnest(ARRAY[model_file_id, lod_file_id, thumbnail_file_id])
                                FROM generated_content_assets WHERE id = ?)
                """).params(expires, assetId).update();
        audit.record(new AdminAuditLog.Entry(adminPlayerId, "GENERATION_CONTENT_REJECT", "GENERATED_CONTENT_ASSET",
                assetId.toString(), reason(review),
                Map.of("profile", row.get("profile_code"), "contentKey", row.get("content_key")), null, requestIp));
        return Map.of("assetId", assetId, "status", "REJECTED");
    }

    /**
     * 승인본 끄기 (8번 3단계): 게임에서 바로 빠지고 도감은 기본 모양을 쓴다. 다시 켜면 APPROVED 로 돌아간다
     * (그 사이 같은 키에 다른 승인본이 생겼으면 켤 수 없다).
     */
    @Transactional
    public Map<String, Object> setDisabled(UUID adminPlayerId, UUID assetId, boolean disable, Review review,
            String requestIp) {
        String why = reason(review);
        Map<String, Object> row = lockAsset(assetId);
        String from = String.valueOf(row.get("status"));
        String to = disable ? "DISABLED" : "APPROVED";
        if (disable ? !"APPROVED".equals(from) : !"DISABLED".equals(from)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    disable ? "승인된 결과만 끌 수 있습니다." : "꺼 둔 결과만 다시 켤 수 있습니다.", "status", from);
        }
        try {
            db.sql("UPDATE generated_content_assets SET status = ?, updated_at = now() WHERE id = ?")
                    .params(to, assetId).update();
        } catch (org.springframework.dao.DataIntegrityViolationException e) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "같은 콘텐츠에 다른 승인본이 있습니다.", "contentKey", row.get("content_key"));
        }
        audit.record(new AdminAuditLog.Entry(adminPlayerId,
                disable ? "GENERATION_CONTENT_DISABLE" : "GENERATION_CONTENT_ENABLE", "GENERATED_CONTENT_ASSET",
                assetId.toString(), why, Map.of("profile", row.get("profile_code"), "contentKey", row.get("content_key")),
                null, requestIp));
        return Map.of("assetId", assetId, "status", to);
    }

    // --- 게임 (승인본만) ------------------------------------------------------

    /** 승인된 결과만 게임(7번 도감)에 준다. 승인 전 · 반려 · 끈 결과는 여기 나오지 않는다. */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> approved(String profileCode) {
        return db.sql("""
                SELECT a.content_key, a.model_file_id, a.lod_file_id, a.thumbnail_file_id, a.model_sha256, a.lod_sha256,
                       a.display_length_m, a.reviewed_at
                  FROM generated_content_assets a
                 WHERE a.profile_code = ? AND a.status = 'APPROVED'
                 ORDER BY a.content_key
                """).param(profileCode).query().listOfRows().stream().map(row -> {
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("contentKey", row.get("content_key"));
                    out.put("modelUrl", url((UUID) row.get("model_file_id"), GAME_URL_TTL));
                    out.put("lodUrl", url((UUID) row.get("lod_file_id"), GAME_URL_TTL));
                    out.put("thumbnailUrl", url((UUID) row.get("thumbnail_file_id"), GAME_URL_TTL));
                    out.put("modelSha256", row.get("model_sha256"));
                    out.put("lodSha256", row.get("lod_sha256"));
                    out.put("displayLengthM", row.get("display_length_m"));
                    out.put("approvedAt", row.get("reviewed_at"));
                    return out;
                }).toList();
    }

    // --- 공통 --------------------------------------------------------------

    private Map<String, Object> lockAsset(UUID assetId) {
        return db.sql("SELECT * FROM generated_content_assets WHERE id = ? FOR UPDATE").param(assetId)
                .query().listOfRows().stream().findFirst().orElseThrow(ApiV1Exception::notFound);
    }

    /** 작업이 실패 · 시간 초과 · 취소로 끝났는데 아직 GENERATING 이면 FAILED 로 보여 준다. */
    static Map<String, Object> view(Map<String, Object> row) {
        Map<String, Object> out = new LinkedHashMap<>();
        String status = String.valueOf(row.get("status"));
        String jobStatus = String.valueOf(row.get("job_status"));
        if ("GENERATING".equals(status) && !ACTIVE_JOB.contains(jobStatus)) {
            status = "SUCCEEDED".equals(jobStatus) ? "GENERATING" : "FAILED";
        }
        out.put("assetId", row.get("id"));
        out.put("profile", row.get("profile_code"));
        out.put("contentKey", row.get("content_key"));
        out.put("status", status);
        out.put("jobId", row.get("generation_job_id"));
        out.put("jobStatus", jobStatus);
        out.put("errorCode", row.get("error_code"));
        out.put("errorMessage", row.get("error_message"));
        out.put("modelSha256", row.get("model_sha256"));
        out.put("lodSha256", row.get("lod_sha256"));
        out.put("promptVersion", row.get("prompt_version"));
        out.put("sourceKind", row.get("source_kind"));
        out.put("imageModel", row.get("image_model"));
        out.put("modelName", row.get("model_name"));
        out.put("modelVersion", row.get("model_version"));
        out.put("displayLengthM", row.get("display_length_m"));
        out.put("createdAt", row.get("created_at"));
        out.put("reviewedAt", row.get("reviewed_at"));
        out.put("reviewedBy", row.get("reviewed_by_nickname"));
        out.put("reviewNote", row.get("review_note"));
        return out;
    }

    private String url(UUID fileId, Duration ttl) {
        if (fileId == null) {
            return null;
        }
        return files.findById(fileId).filter(UploadedFile::isAvailable)
                .map(file -> storage.presignDownload(file.getStorageKey(), ttl).toString())
                .orElse(null);
    }

    private static String reason(Review review) {
        if (review == null || blank(review.reason())) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "사유를 적어 주세요.");
        }
        return review.reason().trim();
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private static String trimmed(String value, int max) {
        if (blank(value)) {
            return null;
        }
        String t = value.trim();
        return t.length() <= max ? t : t.substring(0, max);
    }
}
