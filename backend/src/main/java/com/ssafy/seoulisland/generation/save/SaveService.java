package com.ssafy.seoulisland.generation.save;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.vehiclemodel.VehicleGradeLimits;
import com.ssafy.seoulisland.vehiclemodel.VehicleModelService;
import com.ssafy.seoulisland.asset.AssetFile;
import com.ssafy.seoulisland.asset.AssetFileRepository;
import com.ssafy.seoulisland.asset.AssetFileRole;
import com.ssafy.seoulisland.asset.AssetLifecycleStatus;
import com.ssafy.seoulisland.asset.AssetTransfer;
import com.ssafy.seoulisland.asset.AssetTransferRepository;
import com.ssafy.seoulisland.asset.AssetType;
import com.ssafy.seoulisland.asset.OwnedAsset;
import com.ssafy.seoulisland.asset.OwnedAssetRepository;
import com.ssafy.seoulisland.asset.TransferType;
import com.ssafy.seoulisland.catalog.ItemDefinition;
import com.ssafy.seoulisland.customization.CustomizationDtos.CustomizationResponse;
import com.ssafy.seoulisland.customization.CustomizationStore;
import com.ssafy.seoulisland.economy.BusinessOperation;
import com.ssafy.seoulisland.economy.BusinessOperationRepository;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.CoinTransaction;
import com.ssafy.seoulisland.economy.CoinTransactionRepository;
import com.ssafy.seoulisland.economy.OperationStatus;
import com.ssafy.seoulisland.generation.GeneratedAsset;
import com.ssafy.seoulisland.generation.GeneratedAssetRepository;
import com.ssafy.seoulisland.generation.GenerationArtifact;
import com.ssafy.seoulisland.generation.GenerationArtifactRepository;
import com.ssafy.seoulisland.generation.GenerationJob;
import com.ssafy.seoulisland.generation.GenerationJobRepository;
import com.ssafy.seoulisland.generation.JobStatus;
import com.ssafy.seoulisland.generation.UploadedFile;
import com.ssafy.seoulisland.generation.ValidationStatus;
import com.ssafy.seoulisland.generation.VehicleTemplate;
import com.ssafy.seoulisland.generation.save.SaveDtos.ActiveVehicleDetail;
import com.ssafy.seoulisland.generation.save.SaveDtos.AssetItem;
import com.ssafy.seoulisland.generation.save.SaveDtos.AssetListResponse;
import com.ssafy.seoulisland.generation.save.SaveDtos.SaveResponse;
import com.ssafy.seoulisland.generation.save.SaveDtos.VehicleTemplateDetail;
import com.ssafy.seoulisland.generation.save.SaveDtos.VehicleTemplateRef;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.identity.GamePlayerRepository;
import com.ssafy.seoulisland.vehicle.VehicleAppearance;
import com.ssafy.seoulisland.vehicle.VehicleInstance;
import com.ssafy.seoulisland.vehicle.VehicleInstanceRepository;

import com.ssafy.seoulisland.storage.ObjectStorage;

import com.ssafy.seoulisland.vehicle.PlayerVehicleSelection;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * 생성 결과 저장 = MVP 3 의 유일한 결제 지점.
 *
 * <p>생성과 미리보기는 무료다. 여기서 성공할 때만 코인이 빠진다 (docs/mvp.md:790).
 * 실패 환불이 아예 생기지 않도록 설계된 순서다.
 *
 * <p><b>잠금 순서는 작업 → artifact → 지갑</b> (docs/mvp.md:865). 모든 요청이 같은 순서로
 * 잠가야 서로를 기다리다 교착하지 않는다.
 *
 * <p>중복 차감을 막는 장치가 세 겹이다.
 * <ol>
 *   <li>{@code business_operations} 의 {@code (actor, type, idempotency_key)} 유일 조건 —
 *       같은 키의 재시도는 저장된 응답을 그대로 돌려준다.</li>
 *   <li>{@code generated_assets.generation_job_id} 유일 조건 — 키가 달라도 같은 작업 결과는
 *       한 번만 구매된다.</li>
 *   <li>작업 행 잠금 — 동시에 들어온 두 요청이 같은 검사를 동시에 통과하지 못한다.</li>
 * </ol>
 */
@Service
public class SaveService {

    /** 내 자산 목록 한 페이지 기본·최대 크기 (docs/api/mvp4-marketplace-api.md §1.4 와 같은 규칙). */
    public static final int ASSET_PAGE_DEFAULT = 20;
    public static final int ASSET_PAGE_MAX = 50;

    static final String OPERATION_TYPE = "VEHICLE_SAVE";

    private final GenerationJobRepository jobs;
    private final GenerationArtifactRepository artifacts;
    private final GeneratedAssetRepository generatedAssets;
    private final OwnedAssetRepository ownedAssets;
    private final AssetFileRepository assetFiles;
    private final AssetTransferRepository assetTransfers;
    private final VehicleInstanceRepository vehicleInstances;
    private final GamePlayerRepository players;
    private final BusinessOperationRepository operations;
    private final CoinTransactionRepository coinTransactions;
    private final ObjectMapper json;
    private final CustomizationStore customizations;
    private final VehicleModelService vehicleModels;
    private final VehicleGradeLimits gradeLimits;
    private final JdbcClient db;

    /** 13번 10장 #9: 차 내구도 감속 (없으면 감속 없음) */
    private com.ssafy.seoulisland.vehicle.VehicleWear wear;

    /** 무료 기본 차 지급이 켜져 있으면(예전 테스트 픽스처만) 예전 기본 차도 탄다. 운영은 꺼짐 → 기본 차는 고른 차로 인정하지 않는다 */
    boolean baseGrantEnabled;

    @org.springframework.beans.factory.annotation.Autowired
    void baseGrantEnabled(@org.springframework.beans.factory.annotation.Value("${app.vehicle.base-grant-enabled:false}") boolean enabled) {
        this.baseGrantEnabled = enabled;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void vehicleWear(com.ssafy.seoulisland.vehicle.VehicleWear wear) {
        this.wear = wear;
    }

    public SaveService(GenerationJobRepository jobs, GenerationArtifactRepository artifacts,
            GeneratedAssetRepository generatedAssets, OwnedAssetRepository ownedAssets,
            AssetFileRepository assetFiles, AssetTransferRepository assetTransfers,
            VehicleInstanceRepository vehicleInstances, GamePlayerRepository players,
            BusinessOperationRepository operations, CoinTransactionRepository coinTransactions,
            ObjectMapper json, CustomizationStore customizations,
            VehicleModelService vehicleModels, VehicleGradeLimits gradeLimits, JdbcClient db) {
        this.gradeLimits = gradeLimits;
        this.db = db;
        this.jobs = jobs;
        this.artifacts = artifacts;
        this.generatedAssets = generatedAssets;
        this.ownedAssets = ownedAssets;
        this.assetFiles = assetFiles;
        this.assetTransfers = assetTransfers;
        this.vehicleInstances = vehicleInstances;
        this.players = players;
        this.operations = operations;
        this.coinTransactions = coinTransactions;
        this.json = json;
        this.customizations = customizations;
        this.vehicleModels = vehicleModels;
    }

    @Transactional
    public SaveResponse save(UUID playerId, UUID jobId, String idempotencyKey) {
        String requestHash = hash(jobId.toString());

        Optional<SaveResponse> replayed = replay(playerId, idempotencyKey, requestHash);
        if (replayed.isPresent()) {
            return replayed.get();
        }

        // 1) 작업 잠금. 여기서부터 같은 작업에 대한 다른 저장 요청은 줄을 선다.
        GenerationJob job = jobs.findByIdForUpdate(jobId)
                .filter(found -> found.getRequesterPlayer().getId().equals(playerId))
                // 차량 작업만 차고에 저장한다. 운영자 미리 만들기(물고기 등)는 승인 흐름으로 간다.
                .filter(found -> found.getJobType() == com.ssafy.seoulisland.generation.JobType.IMAGE_TO_VEHICLE)
                .orElseThrow(ApiV1Exception::notFound);
        if (job.getStatus() != JobStatus.SUCCEEDED) {
            throw ApiV1Exception.detailed(ErrorCode.ARTIFACT_NOT_READY,
                    "아직 저장할 수 있는 결과가 아닙니다.",
                    "jobId", jobId, "status", job.getStatus().name());
        }

        // 2) 검사 결과 잠금
        GenerationArtifact artifact = artifacts.findByJobIdForUpdate(jobId)
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.ARTIFACT_NOT_READY,
                        "아직 저장할 수 있는 결과가 아닙니다."));
        if (artifact.getValidationStatus() != ValidationStatus.PASSED) {
            throw ApiV1Exception.detailed(ErrorCode.ARTIFACT_NOT_READY,
                    "검사를 통과한 결과만 저장할 수 있습니다.",
                    "jobId", jobId, "validationStatus", artifact.getValidationStatus().name());
        }
        if (generatedAssets.existsByGenerationJobId(jobId)) {
            throw ApiV1Exception.detailed(ErrorCode.ALREADY_PURCHASED,
                    "이미 저장한 결과입니다.", "jobId", jobId);
        }

        // 3) 지갑 잠금
        GamePlayer buyer = players.findByIdForUpdate(playerId).orElseThrow(ApiV1Exception::notFound);

        // 4) 등급별 보유 한도 — 새 AI 차는 일반 등급 (지갑 잠금 뒤라 같은 회원의 동시 저장이 함께 넘지 못함)
        VehicleGradeLimits.Full full = gradeLimits.check(playerId, VehicleGradeLimits.COMMON, null, null);
        if (full != null) {
            throw ApiV1Exception.detailed(ErrorCode.VEHICLE_GRADE_LIMIT, full.message(),
                    "grade", full.grade(), "gradeName", full.gradeName(), "count", full.count(), "limit", full.limit());
        }

        VehicleTemplate template = job.getVehicleTemplate();
        ItemDefinition priced = template.getTemplateItem();
        long price = priced.getBasePrice();
        // 무료(0 냥)면 차감도 원장도 없다. 원장은 0 원 거래를 허용하지 않는다 (ck_coin_transaction_amount).
        if (price > 0 && !buyer.debit(price)) {
            throw ApiV1Exception.detailed(ErrorCode.INSUFFICIENT_COIN,
                    "코인이 모자랍니다.",
                    "price", price, "coinBalance", buyer.getCoinBalance());
        }

        BusinessOperation operation = startOperation(buyer, idempotencyKey, requestHash);

        if (price > 0) {
            coinTransactions.save(new CoinTransaction(buyer, -price, buyer.getCoinBalance(),
                    CoinReasonType.VEHICLE_SAVE, jobId, operation, CoinLegType.PRIMARY));
        }

        OwnedAsset asset = ownedAssets.save(
                new OwnedAsset(AssetType.VEHICLE, priced, buyer, buyer, true));
        asset.activate();
        ownedAssets.flush();

        generatedAssets.save(new GeneratedAsset(asset.getId(), job, artifact,
                generationMetadata(job, artifact)));
        // 외형 편집 능력은 서버 검사기가 이 GLB 에서 직접 확인해 둔 값만 옮긴다 (요청 중 GLB 를 다시 열지 않음).
        vehicleInstances.save(new VehicleInstance(asset.getId(), template, "{}",
                VehicleAppearance.capabilityJsonFromValidationReport(artifact.getValidationReportJson(), json)));
        assetTransfers.save(new AssetTransfer(asset, null, buyer, TransferType.CREATE, operation));

        linkPermanentFiles(asset, artifact);
        // 만든 그림(입력 사진)도 차와 함께 보관한다 — 내 차 목록에 원본으로 보여 준다. 차를 지우면 다시 기한을 건다
        db.sql("""
                UPDATE uploaded_files SET expires_at = NULL
                 WHERE purged_at IS NULL
                   AND id IN (SELECT uploaded_file_id FROM generation_job_inputs WHERE generation_job_id = ?)
                """).param(jobId).update();

        SaveResponse response = new SaveResponse(operation.getId(), asset.getId(),
                new VehicleTemplateRef(template.getCode(), template.getVersion()),
                price, buyer.getCoinBalance());

        operation.commit(201, json.writeValueAsString(response), Instant.now());
        flushPurchase();
        return response;
    }

    // --- 멱등성 -------------------------------------------------------------

    /**
     * 같은 키로 다시 들어온 요청 처리.
     *
     * <p>같은 키 + 같은 요청이면 저장해 둔 응답을 그대로 돌려준다. 네트워크 재시도로
     * 코인이 두 번 빠지면 안 되기 때문이다. 같은 키 + 다른 요청이면 409 다 — 키를
     * 재활용하는 클라이언트를 조용히 받아 주면 어떤 결제가 어떤 요청이었는지 추적할 수 없다.
     */
    private Optional<SaveResponse> replay(UUID playerId, String idempotencyKey, String requestHash) {
        Optional<BusinessOperation> existing = operations
                .findByActorPlayerIdAndOperationTypeAndIdempotencyKey(playerId, OPERATION_TYPE, idempotencyKey);
        if (existing.isEmpty()) {
            return Optional.empty();
        }
        BusinessOperation operation = existing.get();
        if (!operation.getRequestHash().equals(requestHash)) {
            throw ApiV1Exception.detailed(ErrorCode.IDEMPOTENCY_KEY_REUSED,
                    "같은 키로 다른 요청을 보냈습니다.", "idempotencyKey", idempotencyKey);
        }
        if (operation.getStatus() == OperationStatus.COMMITTED && operation.getResponseBodyJson() != null) {
            return Optional.of(json.readValue(operation.getResponseBodyJson(), SaveResponse.class));
        }
        // 아직 끝나지 않은 같은 요청이 처리 중이다. 지금 또 진행하면 두 번 차감된다.
        throw ApiV1Exception.detailed(ErrorCode.ASSET_BUSY,
                "같은 요청이 처리 중입니다. 잠시 뒤 상태를 다시 확인해 주세요.",
                "idempotencyKey", idempotencyKey);
    }

    private BusinessOperation startOperation(GamePlayer buyer, String idempotencyKey, String requestHash) {
        try {
            return operations.saveAndFlush(
                    new BusinessOperation(buyer, OPERATION_TYPE, idempotencyKey, requestHash));
        } catch (DataIntegrityViolationException e) {
            // 같은 키의 요청이 바로 직전에 끼어들었다. 두 번 차감하지 않고 멈춘다.
            throw ApiV1Exception.detailed(ErrorCode.ASSET_BUSY,
                    "같은 요청이 처리 중입니다. 잠시 뒤 상태를 다시 확인해 주세요.",
                    "idempotencyKey", idempotencyKey);
        }
    }

    /** `uq_generated_asset_job` 위반은 "같은 작업을 이미 샀다"는 뜻이다. */
    private void flushPurchase() {
        try {
            generatedAssets.flush();
        } catch (DataIntegrityViolationException e) {
            String message = String.valueOf(e.getMostSpecificCause().getMessage());
            if (message.contains("uq_generated_asset_job")) {
                throw ApiV1Exception.of(ErrorCode.ALREADY_PURCHASED, "이미 저장한 결과입니다.");
            }
            throw e;
        }
    }

    // --- 영구 승격 ----------------------------------------------------------

    /**
     * 산 파일은 만료 정리 대상에서 빼고 자산에 붙인다.
     *
     * <p>{@code expires_at} 을 비우는 것이 "영구 보관"의 표시다. 7일 정리 작업은
     * {@code expires_at} 이 있는 행만 지우므로, 이 한 줄이 구매한 차가 사라지는 것을 막는다
     * (docs/mvp.md:436).
     */
    private void linkPermanentFiles(OwnedAsset asset, GenerationArtifact artifact) {
        UploadedFile model = artifact.getModelFile();
        model.promoteToPermanent();
        assetFiles.save(new AssetFile(asset, model, AssetFileRole.GLB));

        UploadedFile thumbnail = artifact.getThumbnailFile();
        if (thumbnail != null) {
            thumbnail.promoteToPermanent();
            assetFiles.save(new AssetFile(asset, thumbnail, AssetFileRole.THUMBNAIL));
        }
    }

    /** 감사용 계보: 모델·버전·템플릿·스타일·입력 작업. */
    private String generationMetadata(GenerationJob job, GenerationArtifact artifact) {
        return json.writeValueAsString(java.util.Map.of(
                "modelName", job.getModelName(),
                "modelVersion", job.getModelVersion(),
                "vehicleTemplate", java.util.Map.of(
                        "code", job.getVehicleTemplate().getCode(),
                        "version", job.getVehicleTemplate().getVersion()),
                "styleProfile", java.util.Map.of(
                        "code", job.getStyleProfile().getCode(),
                        "version", job.getStyleProfile().getVersion()),
                "generationJobId", job.getId().toString(),
                "generationArtifactId", artifact.getId().toString()));
    }

    // --- 조회 --------------------------------------------------------------

    /**
     * 내 자산 목록.
     *
     * <p>조립을 서비스 안에서 끝낸다. {@code open-in-view=false} 라 컨트롤러는 트랜잭션
     * 밖이고, 거기서 지연 로딩을 건드리면 {@code LazyInitializationException} 이 난다
     * (ERROR_LOG ERR-20261019-013).
     *
     * <p>signed URL 발급도 여기서 한다. 저장 키는 바깥으로 나가지 않는다.
     */
    @Transactional(readOnly = true)
    public AssetListResponse listAssets(UUID playerId, AssetType type, String cursor, int size,
            ObjectStorage storage, Duration previewTtl) {
        int pageSize = Math.max(1, Math.min(ASSET_PAGE_MAX, size));
        List<OwnedAsset> rows;
        if (cursor == null || cursor.isBlank()) {
            rows = ownedAssets.findPage(playerId, type.name(), pageSize + 1);
        } else {
            AssetCursor after = AssetCursor.decode(cursor);
            rows = ownedAssets.findPageAfter(playerId, type.name(), after.createdAt(), after.id(), pageSize + 1);
        }
        boolean more = rows.size() > pageSize;
        List<OwnedAsset> page = more ? rows.subList(0, pageSize) : rows;

        // 자산마다 파일·템플릿을 따로 묻지 않고 페이지 단위로 두 번에 읽는다 (예전: 자산 1개당 쿼리 4~5개).
        List<UUID> ids = page.stream().map(OwnedAsset::getId).toList();
        Map<UUID, Map<AssetFileRole, AssetFile>> filesByAsset = new java.util.HashMap<>();
        Map<UUID, VehicleTemplateRef> templateByAsset = new java.util.HashMap<>();
        Map<UUID, VehicleInstance> instanceByAsset = new java.util.HashMap<>();
        if (!ids.isEmpty()) {
            for (AssetFile file : assetFiles.findWithFilesByAssetIds(ids)) {
                filesByAsset.computeIfAbsent(file.getAsset().getId(), id -> new java.util.EnumMap<>(AssetFileRole.class))
                        .putIfAbsent(file.getFileRole(), file);
            }
            for (VehicleInstance instance : vehicleInstances.findWithTemplateByAssetIds(ids)) {
                instanceByAsset.put(instance.getOwnedAssetId(), instance);
                templateByAsset.put(instance.getOwnedAssetId(), new VehicleTemplateRef(
                        instance.getVehicleTemplate().getCode(), instance.getVehicleTemplate().getVersion()));
            }
        }
        Map<UUID, String> sourceKeys = sourceKeys(ids);
        // 관리자가 끈 생성 자산(8번 3단계)은 GLB · 썸네일을 빼서 게임이 기본 모양을 쓰게 한다
        for (UUID disabled : disabledGenerated(ids)) {
            Map<AssetFileRole, AssetFile> files = filesByAsset.get(disabled);
            if (files != null) {
                files.remove(AssetFileRole.GLB);
                files.remove(AssetFileRole.THUMBNAIL);
            }
        }
        List<AssetItem> items = page.stream().map(asset -> {
            Map<AssetFileRole, AssetFile> files = filesByAsset.getOrDefault(asset.getId(), Map.of());
            VehicleInstance instance = instanceByAsset.get(asset.getId());
            // 꾸미기 필드(차량 꾸미기 §2). 차가 아닌 자산은 GLB/false/null 로 둔다.
            boolean procedural = instance != null && instance.isProcedural();
            // 지금 성능 모델 (주인이 가진 것만 · 없으면 기본 OPEN 일반) — 편집기가 그 차종 옆면 · 등급 휠로 보여 준다
            var model = instance == null ? java.util.Optional.<VehicleModelService.Model>empty()
                    : vehicleModels.effectiveModel(asset.getId(), asset.getOwnerPlayer().getId());
            boolean customizable = procedural
                    && model.map(m -> !VehicleModelService.REWARD_F1.equals(m.code())).orElse(true);
            return new AssetItem(
                    asset.getId(),
                    asset.getAssetType().name(),
                    asset.getLifecycleStatus(),
                    templateByAsset.get(asset.getId()),
                    signed(files.get(AssetFileRole.GLB), storage, previewTtl),
                    signed(files.get(AssetFileRole.THUMBNAIL), storage, previewTtl),
                    asset.getCreatedAt(),
                    instance == null ? null : appearanceView(instance),
                    instance == null ? null : instance.getAppearanceRevision(),
                    instance == null ? null : capabilityView(instance),
                    instance == null ? CustomizationStore.GLB : instance.getAppearanceKind(),
                    customizable,
                    customizable ? instance.getActiveCustomizationId() : null,
                    instance == null ? null : model.map(VehicleModelService.Model::bodyClass).orElse("OPEN"),
                    instance == null ? null : model.map(VehicleModelService.Model::gradeCode).orElse("COMMON"),
                    instance == null ? null : model.map(VehicleModelService.Model::code).orElse(VehicleModelService.STARTER),
                    sourceKeys.containsKey(asset.getId())
                            ? storage.presignDownload(sourceKeys.get(asset.getId()), previewTtl).toString() : null);
        }).toList();

        OwnedAsset last = page.isEmpty() ? null : page.get(page.size() - 1);
        String nextCursor = more ? new AssetCursor(last.getCreatedAt(), last.getId()).encode() : null;
        return new AssetListResponse(items, nextCursor);
    }

    /**
     * 목록 커서. 클라이언트에게는 뜻 없는 문자열이다 (docs/api/mvp4-marketplace-api.md §1.4).
     * 안에는 마지막 항목의 (created_at, id) 가 들어 있어 다음 페이지를 인덱스에서 바로 이어 읽는다.
     */
    record AssetCursor(Instant createdAt, UUID id) {

        String encode() {
            String raw = createdAt.toString() + "|" + id;
            return java.util.Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(raw.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        }

        static AssetCursor decode(String cursor) {
            try {
                String raw = new String(java.util.Base64.getUrlDecoder().decode(cursor),
                        java.nio.charset.StandardCharsets.UTF_8);
                int bar = raw.indexOf('|');
                return new AssetCursor(Instant.parse(raw.substring(0, bar)), UUID.fromString(raw.substring(bar + 1)));
            } catch (RuntimeException e) {
                throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "목록 커서가 올바르지 않습니다.", "cursor", cursor);
            }
        }
    }

    /**
     * 활성 차량 한 대를 게임이 쓸 수 있는 모양으로 편다.
     *
     * <p>{@link #listAssets} 와 같은 이유로 트랜잭션 안에서 조립한다
     * (ERROR_LOG ERR-20261019-013).
     *
     * <p>차를 산 뒤 템플릿이 새 버전으로 올라가도 <b>살 때 박아 둔 버전을 그대로 쓴다</b>.
     * {@code vehicle_instances.vehicle_template_id} 가 그 버전을 가리키기 때문이다.
     * 어제 산 차가 오늘 갑자기 다르게 달리면 안 된다.
     */
    @Transactional(readOnly = true)
    public ActiveVehicleDetail describeActiveVehicle(PlayerVehicleSelection selection,
            ObjectStorage storage, Duration previewTtl) {
        OwnedAsset asset = selection.getVehicleAsset();
        // 월드 입장마다 부르는 경로라 파일·템플릿을 fetch join 으로 한 번씩만 읽는다.
        Map<AssetFileRole, AssetFile> files = assetFiles.findWithFilesByAssetIds(List.of(asset.getId())).stream()
                .collect(java.util.stream.Collectors.toMap(AssetFile::getFileRole, file -> file, (a, b) -> a));
        if (!disabledGenerated(List.of(asset.getId())).isEmpty()) {
            // 관리자가 끈 생성 자산: 차는 그대로 타되 모양은 기본 차 (8번 3단계)
            files.remove(AssetFileRole.GLB);
            files.remove(AssetFileRole.THUMBNAIL);
        }
        VehicleInstance instance = vehicleInstances.findWithTemplateByAssetIds(List.of(asset.getId()))
                .stream().findFirst().orElse(null);
        VehicleTemplateDetail template = null;
        if (instance != null) {
            VehicleTemplate tpl = instance.getVehicleTemplate();
            // 성능 모델(V41): 이 차에 적힌 모델을 지금 주인이 가졌으면 그 physics 를 템플릿 값 위에 덮는다
            //  (겉모습 · 붙임새는 그대로). 없거나 거래로 주인이 바뀌어 새 주인이 안 가졌으면 템플릿 값 그대로
            JsonNode physics = readJson(tpl.getPhysicsConfigJson());
            JsonNode model = null;
            var effective = vehicleModels.effectiveModel(asset.getId(), asset.getOwnerPlayer().getId());
            if (effective.isPresent() && physics instanceof tools.jackson.databind.node.ObjectNode base) {
                var merged = base.deepCopy();
                merged.setAll((tools.jackson.databind.node.ObjectNode) json.valueToTree(vehicleModels.physicsOf(effective.get())));
                // 13번 5장: 내구도 70% 아래면 최고 속도 · 터보 −3% (플래그 VEHICLE_WEAR_ENABLED 꺼짐이면 1)
                double slow = wear == null ? 1 : wear.speedFactor(asset.getId());
                if (slow < 1) for (String f : new String[] { "maxSpeed", "boostSpeed" })
                    if (merged.get(f) != null && merged.get(f).isNumber())
                        merged.put(f, Math.round(merged.get(f).asDouble() * slow * 1000) / 1000.0);
                physics = merged;
                model = json.valueToTree(vehicleModels.view(effective.get(), true));
            }
            template = new VehicleTemplateDetail(tpl.getCode(), tpl.getVersion(),
                    physics, readJson(tpl.getAttachmentConfigJson()), model);
        }
        return new ActiveVehicleDetail(
                selection.getWorld().getId(),
                asset.getId(),
                template,
                signed(files.get(AssetFileRole.GLB), storage, previewTtl),
                signed(files.get(AssetFileRole.THUMBNAIL), storage, previewTtl),
                selection.getUpdatedAt(),
                instance == null ? null : appearanceView(instance),
                instance == null ? null : instance.getAppearanceRevision(),
                instance == null ? null : capabilityView(instance),
                instance == null ? CustomizationStore.GLB : instance.getAppearanceKind(),
                activeCustomization(asset.getOwnerPlayer().getId(), asset.getId()));
    }

    /** 저장된 외형 (깨졌으면 원본 색으로 읽는다 — 게임 입장을 막지 않는다) */
    private Map<String, Object> appearanceView(VehicleInstance instance) {
        return VehicleAppearance.read(instance.getAppearanceConfigJson(), json).view();
    }

    /** 외형 편집 능력 (허용 목록 밖의 값은 unsupported) */
    private Map<String, Object> capabilityView(VehicleInstance instance) {
        return VehicleAppearance.readCapability(instance.getAppearanceCapabilityJson(), json).view();
    }

    /**
     * 장착 preset (차량 꾸미기 §5). GLB 차와 아직 장착 전인 차는 null.
     * 새 경로는 appearance_config_json 을 읽지 않는다 — 정본은 vehicle_customizations 다.
     */
    @Transactional(readOnly = true)
    public CustomizationResponse activeCustomization(UUID ownerId, UUID vehicleAssetId) {
        return customizations.activeResponse(ownerId, vehicleAssetId);
    }

    /** 차량 외형 종류. 인스턴스가 없으면(차 아님) GLB 로 본다. */
    @Transactional(readOnly = true)
    public String appearanceKind(UUID vehicleAssetId) {
        return vehicleInstances.findByOwnedAssetId(vehicleAssetId)
                .map(VehicleInstance::getAppearanceKind).orElse(CustomizationStore.GLB);
    }

    /**
     * 예전에 무료로 받은 기본 차인지 (vehicle_instances.procedural_creator_player_id). 기본 차는 이제 없다 —
     * 자동차 매장에서 산 차만 탄다. 그래서 고른 차로 인정하지 않는다 (차고 목록 · 등급 집계에서도 이미 뺀다).
     */
    @Transactional(readOnly = true)
    public boolean isFreeBaseVehicle(UUID vehicleAssetId) {
        if (baseGrantEnabled) return false;
        return db.sql("SELECT EXISTS(SELECT 1 FROM vehicle_instances WHERE owned_asset_id = ? AND procedural_creator_player_id IS NOT NULL)")
                .param(vehicleAssetId).query(Boolean.class).single();
    }

    /** 템플릿 설정은 저장된 JSON 을 그대로 통과시킨다. 서버가 모양을 정의하지 않는다. */
    private JsonNode readJson(String raw) {
        if (raw == null || raw.isBlank()) {
            return json.createObjectNode();
        }
        return json.readTree(raw);
    }

    private String signed(AssetFile file, ObjectStorage storage, Duration previewTtl) {
        return file == null ? null
                : storage.presignDownload(file.getUploadedFile().getStorageKey(), previewTtl).toString();
    }

    /** 관리자가 끈 생성 자산 id (generated_assets.disabled_at) */
    private java.util.Set<UUID> disabledGenerated(List<UUID> assetIds) {
        if (assetIds.isEmpty()) {
            return java.util.Set.of();
        }
        return new java.util.HashSet<>(db.sql("""
                SELECT owned_asset_id FROM generated_assets
                 WHERE disabled_at IS NOT NULL AND owned_asset_id = ANY (?)
                """).param(assetIds.toArray(new UUID[0])).query(UUID.class).list());
    }

    /** AI 차의 원본 그림 (앞모습 입력) 저장 키 — 아직 지우지 않은 것만. 기본 차 · 오래전에 정리된 그림은 없음 */
    private Map<UUID, String> sourceKeys(List<UUID> assetIds) {
        Map<UUID, String> out = new java.util.HashMap<>();
        if (assetIds.isEmpty()) return out;
        db.sql("""
                SELECT ga.owned_asset_id, u.storage_key
                  FROM generated_assets ga
                  JOIN generation_job_inputs i ON i.generation_job_id = ga.generation_job_id AND i.view_role = 'FRONT'
                  JOIN uploaded_files u ON u.id = i.uploaded_file_id AND u.purged_at IS NULL
                 WHERE ga.owned_asset_id = ANY (?)
                """).param(assetIds.toArray(new UUID[0]))
                .query((rs, n) -> Map.entry(rs.getObject(1, UUID.class), rs.getString(2)))
                .list().forEach(e -> out.put(e.getKey(), e.getValue()));
        return out;
    }

    /**
     * 내 차 지우기 (환불 없음). 상태만 BURNED 로 닫고 행 · 계보는 남긴다.
     * 장착 중이면 장착을 풀고, 거래소에 올렸으면 글을 내린다. 원본 그림은 보관 기한을 다시 걸어 정리 작업이 지운다.
     * 처음 받은 기본 차는 다시 받을 수 없어 지우지 않는다. 남의 차 · 없는 차 · 이미 지운 차는 404.
     */
    @Transactional
    public void deleteVehicle(UUID playerId, UUID assetId) {
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(playerId).query(UUID.class).optional()
                .orElseThrow(ApiV1Exception::notFound);
        String kind = db.sql("""
                SELECT vi.appearance_kind FROM owned_assets a JOIN vehicle_instances vi ON vi.owned_asset_id = a.id
                 WHERE a.id = ? AND a.owner_player_id = ? AND a.asset_type = 'VEHICLE' AND a.lifecycle_status <> 'BURNED'
                 FOR UPDATE OF a
                """).params(assetId, playerId).query(String.class).optional()
                .orElseThrow(ApiV1Exception::notFound);
        if (CustomizationStore.PROCEDURAL.equals(kind)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "기본 차는 지울 수 없어요.", "reason", "BASE_VEHICLE");
        }
        db.sql("""
                UPDATE vehicle_listings SET status = 'CANCELLED', cancelled_at = now(), listing_version = listing_version + 1
                 WHERE vehicle_asset_id = ? AND status = 'ACTIVE'
                """).param(assetId).update();
        db.sql("DELETE FROM player_vehicle_selections WHERE vehicle_asset_id = ?").param(assetId).update();
        db.sql("""
                UPDATE owned_assets SET lifecycle_status = 'BURNED', row_version = row_version + 1, updated_at = now()
                 WHERE id = ?
                """).param(assetId).update();
        db.sql("""
                UPDATE uploaded_files SET expires_at = now()
                 WHERE purged_at IS NULL AND id IN (
                       SELECT i.uploaded_file_id FROM generated_assets ga
                         JOIN generation_job_inputs i ON i.generation_job_id = ga.generation_job_id
                        WHERE ga.owned_asset_id = ?)
                """).param(assetId).update();
    }

    /** 활성 차량으로 쓸 수 있는 자산인지. 소유·유형·상태를 모두 본다 (docs/mvp.md:480). */
    @Transactional(readOnly = true)
    public OwnedAsset requireUsableVehicle(UUID playerId, UUID assetId) {
        OwnedAsset asset = ownedAssets.findByIdAndOwnerPlayerId(assetId, playerId)
                .orElseThrow(ApiV1Exception::notFound);
        if (asset.getAssetType() != AssetType.VEHICLE) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST,
                    "자동차가 아닙니다.", "assetId", assetId, "assetType", asset.getAssetType().name());
        }
        if (asset.getLifecycleStatus() != AssetLifecycleStatus.ACTIVE) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_STATE_TRANSITION,
                    "지금 쓸 수 있는 자동차가 아닙니다.",
                    "assetId", assetId, "lifecycleStatus", asset.getLifecycleStatus().name());
        }
        return asset;
    }

    static String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 을 쓸 수 없습니다", e);
        }
    }
}
