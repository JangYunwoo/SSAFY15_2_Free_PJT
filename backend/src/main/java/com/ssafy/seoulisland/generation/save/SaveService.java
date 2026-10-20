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
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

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
import com.ssafy.seoulisland.generation.save.SaveDtos.SaveResponse;
import com.ssafy.seoulisland.generation.save.SaveDtos.VehicleTemplateDetail;
import com.ssafy.seoulisland.generation.save.SaveDtos.VehicleTemplateRef;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.identity.GamePlayerRepository;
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

    public SaveService(GenerationJobRepository jobs, GenerationArtifactRepository artifacts,
            GeneratedAssetRepository generatedAssets, OwnedAssetRepository ownedAssets,
            AssetFileRepository assetFiles, AssetTransferRepository assetTransfers,
            VehicleInstanceRepository vehicleInstances, GamePlayerRepository players,
            BusinessOperationRepository operations, CoinTransactionRepository coinTransactions,
            ObjectMapper json) {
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

        VehicleTemplate template = job.getVehicleTemplate();
        ItemDefinition priced = template.getTemplateItem();
        long price = priced.getBasePrice();
        // 무료(0 벨)면 차감도 원장도 없다. 원장은 0 원 거래를 허용하지 않는다 (ck_coin_transaction_amount).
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
                new OwnedAsset(AssetType.VEHICLE, priced, buyer, buyer, false));
        asset.activate();
        ownedAssets.flush();

        generatedAssets.save(new GeneratedAsset(asset.getId(), job, artifact,
                generationMetadata(job, artifact)));
        vehicleInstances.save(new VehicleInstance(asset.getId(), template, "{}"));
        assetTransfers.save(new AssetTransfer(asset, null, buyer, TransferType.CREATE, operation));

        linkPermanentFiles(asset, artifact);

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
    public List<AssetItem> listAssets(UUID playerId, AssetType type,
            ObjectStorage storage, Duration previewTtl) {
        return ownedAssets.findByOwnerPlayerIdAndAssetTypeOrderByCreatedAtDescIdDesc(playerId, type).stream()
                .map(asset -> toItem(asset, storage, previewTtl))
                .toList();
    }

    private AssetItem toItem(OwnedAsset asset, ObjectStorage storage, Duration previewTtl) {
        Map<AssetFileRole, AssetFile> files = assetFiles.findByAssetId(asset.getId()).stream()
                .collect(java.util.stream.Collectors.toMap(AssetFile::getFileRole, file -> file, (a, b) -> a));
        VehicleTemplateRef template = vehicleInstances.findByOwnedAssetId(asset.getId())
                .map(instance -> new VehicleTemplateRef(
                        instance.getVehicleTemplate().getCode(),
                        instance.getVehicleTemplate().getVersion()))
                .orElse(null);
        return new AssetItem(
                asset.getId(),
                asset.getAssetType().name(),
                asset.getLifecycleStatus(),
                template,
                signed(files.get(AssetFileRole.GLB), storage, previewTtl),
                signed(files.get(AssetFileRole.THUMBNAIL), storage, previewTtl),
                asset.getCreatedAt());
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
        Map<AssetFileRole, AssetFile> files = assetFiles.findByAssetId(asset.getId()).stream()
                .collect(java.util.stream.Collectors.toMap(AssetFile::getFileRole, file -> file, (a, b) -> a));
        VehicleTemplateDetail template = vehicleInstances.findByOwnedAssetId(asset.getId())
                .map(instance -> {
                    VehicleTemplate tpl = instance.getVehicleTemplate();
                    return new VehicleTemplateDetail(tpl.getCode(), tpl.getVersion(),
                            readJson(tpl.getPhysicsConfigJson()), readJson(tpl.getAttachmentConfigJson()));
                })
                .orElse(null);
        return new ActiveVehicleDetail(
                selection.getWorld().getId(),
                asset.getId(),
                template,
                signed(files.get(AssetFileRole.GLB), storage, previewTtl),
                signed(files.get(AssetFileRole.THUMBNAIL), storage, previewTtl),
                selection.getUpdatedAt());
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
