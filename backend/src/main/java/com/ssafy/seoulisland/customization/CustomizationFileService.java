package com.ssafy.seoulisland.customization;

import java.awt.image.BufferedImage;
import java.time.Instant;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.config.GenerationProperties;
import com.ssafy.seoulisland.customization.CustomizationDtos.ArtifactRequest;
import com.ssafy.seoulisland.customization.CustomizationDtos.ArtifactResponse;
import com.ssafy.seoulisland.customization.CustomizationDtos.DecalResponse;
import com.ssafy.seoulisland.customization.CustomizationStore.Preset;
import com.ssafy.seoulisland.customization.CustomizationStore.Vehicle;
import com.ssafy.seoulisland.generation.upload.ImageProbe;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;

/**
 * 사용자 decal derivative (§4.9) 와 합성 PNG cache artifact (§4.8).
 *
 * <p>두 경우 모두 클라이언트가 올린 원본(GENERATION_SOURCE, finalize 로 CLEAN)을 서버가 직접 내려받아
 * 다시 확인한다. 업로드 행의 checksum 과 실제 바이트, 실제 형식, 해상도, decode 한 raw RGBA 해시까지 본다.
 * 원본 업로드 파일은 기존 7일 retention 을 그대로 따르고, 서버가 만든 사본만 preset 이 참조한다.
 */
@Service
public class CustomizationFileService {

    public record SourceFile(UUID id, String storageKey, String mimeType, long sizeBytes, String checksum,
            Integer widthPx, Integer heightPx) {
    }

    private final JdbcClient db;
    private final CustomizationStore store;
    private final CustomizationContract contract;
    private final ObjectStorage storage;
    private final StorageProperties storageProperties;
    private final GenerationProperties generation;
    private final org.springframework.context.ApplicationEventPublisher events;
    private final ChassisFit chassisFit;

    public CustomizationFileService(JdbcClient db, CustomizationStore store, CustomizationContract contract,
            ObjectStorage storage, StorageProperties storageProperties, GenerationProperties generation,
            org.springframework.context.ApplicationEventPublisher events, ChassisFit chassisFit) {
        this.db = db;
        this.chassisFit = chassisFit;
        this.events = events;
        this.store = store;
        this.contract = contract;
        this.storage = storage;
        this.storageProperties = storageProperties;
        this.generation = generation;
    }

    /**
     * 내가 올린, finalize 를 마친(CLEAN), 아직 지워지지 않은 원본 업로드. 아니면 404 FILE_NOT_OWNED.
     * {@code lock} 이면 행을 잠근다 (같은 원본으로 동시에 derivative 를 만드는 것을 줄 세운다).
     */
    public SourceFile requireCleanUpload(UUID playerId, UUID fileId, boolean lock) {
        if (fileId == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "fileId 를 입력해 주세요.");
        }
        return db.sql("""
                SELECT id, storage_key, mime_type, size_bytes, checksum, width_px, height_px
                  FROM uploaded_files
                 WHERE id = ? AND uploader_player_id = ? AND purpose = 'GENERATION_SOURCE'
                   AND scan_status = 'CLEAN' AND purged_at IS NULL
                """ + (lock ? " FOR UPDATE" : ""))
                .params(fileId, playerId)
                .query((rs, n) -> new SourceFile(rs.getObject("id", UUID.class), rs.getString("storage_key"),
                        rs.getString("mime_type"), rs.getLong("size_bytes"), rs.getString("checksum"),
                        (Integer) rs.getObject("width_px"), (Integer) rs.getObject("height_px")))
                .optional()
                .orElseThrow(() -> ApiV1Exception.detailed(ErrorCode.FILE_NOT_OWNED,
                        "파일을 찾을 수 없습니다.", "fileId", fileId));
    }

    /**
     * 분석할 자동차 사진 원본에서 EXIF · GPS · XMP · 글 메타데이터를 걷어낸다 (방향만 남김, 픽셀은 다시 압축하지 않음).
     *
     * <p>새 저장 키에 쓰고 파일 행이 그 키 · 크기 · checksum 을 가리키게 한다. 커밋되면 옛 객체를 지우고,
     * 롤백되면 새 객체를 지운다 — 어느 쪽이든 DB 와 저장소가 같은 바이트를 가리킨다 (worker 는 그 checksum 으로 검사).
     * 걷어낼 것이 없으면 그대로.
     */
    public SourceFile stripPhotoMetadata(UUID playerId, SourceFile source, long maxBytes) {
        byte[] body = download(source, maxBytes);
        PhotoMetadataStripper.Stripped stripped = PhotoMetadataStripper.strip(body, source.mimeType());
        if (!stripped.changed()) {
            return source;
        }
        String extension = switch (source.mimeType()) {
            case "image/png" -> "png";
            case "image/webp" -> "webp";
            default -> "jpg";
        };
        String key = storage.sourceKey(playerId, UUID.randomUUID(), extension);
        storage.write(key, stripped.bytes(), source.mimeType());
        String checksum = RgbaImages.sha256(stripped.bytes());
        db.sql("UPDATE uploaded_files SET storage_key = ?, size_bytes = ?, checksum = ? WHERE id = ?")
                .params(key, stripped.bytes().length, checksum, source.id()).update();
        String old = source.storageKey();
        if (org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive()) {
            org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                    new org.springframework.transaction.support.TransactionSynchronization() {
                        @Override
                        public void afterCompletion(int status) {
                            String gone = status == STATUS_COMMITTED ? old : key;
                            try {
                                storage.delete(gone);
                            } catch (RuntimeException e) {
                                // 남은 객체는 고아일 뿐 (가리키는 행이 없음). 다음 정리에서 다룰 필요 없음
                            }
                        }
                    });
        }
        return new SourceFile(source.id(), key, source.mimeType(), stripped.bytes().length, checksum,
                source.widthPx(), source.heightPx());
    }

    // --- decal derivative ---------------------------------------------------

    /** @return derivative 와 새로 만들었는지 */
    public record DecalResult(DecalResponse body, boolean created) {
    }

    /**
     * 원본을 디코드해 metadata 없는 RGBA PNG 로 다시 인코딩한 불변 derivative 를 만든다.
     * 같은 원본이면 같은 derivative 를 돌려준다 (200).
     */
    @Transactional
    public DecalResult createDecal(UUID playerId, UUID sourceFileId) {
        SourceFile source = requireCleanUpload(playerId, sourceFileId, true);
        Optional<DecalResponse> existing = existingDecal(playerId, source.id());
        if (existing.isPresent()) {
            return new DecalResult(existing.get(), false);
        }
        // 지워진 derivative(참조 없이 7일 지난 것)는 행만 남는다. 원본이 아직 있으면 새로 만든다.
        db.sql("""
                DELETE FROM customization_decal_files d USING uploaded_files u
                 WHERE u.id = d.file_id AND d.owner_player_id = ? AND d.source_file_id = ? AND u.purged_at IS NOT NULL
                """).params(playerId, source.id()).update();

        var limits = contract.decalUploadLimits();
        Set<String> allowed = new java.util.HashSet<>();
        limits.path("mimeTypes").forEach(value -> allowed.add(value.asString()));
        if (!allowed.contains(source.mimeType())) {
            throw unsupported("PNG · JPEG 만 decal 로 쓸 수 있습니다.", "mimeType", source.mimeType());
        }
        if (source.sizeBytes() > limits.path("maxBytes").asLong()) {
            throw unsupported("decal 이미지가 너무 큽니다.", "maxBytes", limits.path("maxBytes").asLong());
        }
        byte[] body = download(source, limits.path("maxBytes").asLong());
        ImageProbe.Probed probed = probe(body, source);
        int minSide = limits.path("minSidePx").asInt();
        if (probed.widthPx() < minSide || probed.heightPx() < minSide) {
            throw unsupported("decal 이미지가 너무 작습니다.", "minSidePx", minSide);
        }
        if (probed.pixels() > generation.maxImagePixels()) {
            throw unsupported("decal 이미지 해상도가 너무 큽니다.", "maxPixels", generation.maxImagePixels());
        }
        BufferedImage decoded = RgbaImages.decode(body)
                .orElseThrow(() -> unsupported("이미지를 읽을 수 없습니다.", "fileId", source.id()));

        BufferedImage normalized = RgbaImages.normalize(decoded, limits.path("maxSidePx").asInt());
        byte[] png = RgbaImages.encodePng(normalized);
        // 해시는 실제로 저장한 바이트를 다시 디코드해 계산한다. 브라우저가 받을 것과 같은 값이다.
        BufferedImage stored = RgbaImages.decode(png)
                .orElseThrow(() -> new IllegalStateException("방금 만든 PNG 를 다시 읽지 못했습니다"));
        String rawHash = RgbaImages.sha256(RgbaImages.rawRgba(stored));

        Instant now = Instant.now();
        UUID fileId = UUID.randomUUID();
        String key = storage.customizationKey(playerId, fileId, "png");
        // 참조하는 preset 이 생기기 전까지는 보존 기간 뒤 정리 대상이다. 참조되면 NULL(영구)이 된다.
        insertServerFile(fileId, playerId, "CUSTOMIZATION_DECAL", key, png, stored.getWidth(), stored.getHeight(),
                now.plus(generation.retention()));
        db.sql("""
                INSERT INTO customization_decal_files (file_id, owner_player_id, source_file_id, width_px, height_px,
                                                       raw_rgba_sha256)
                VALUES (?, ?, ?, ?, ?, ?)
                """).params(fileId, playerId, source.id(), stored.getWidth(), stored.getHeight(), rawHash).update();
        storage.write(key, png, "image/png");
        return new DecalResult(signedDecal(fileId, stored.getWidth(), stored.getHeight(), rawHash, key), true);
    }

    private Optional<DecalResponse> existingDecal(UUID playerId, UUID sourceFileId) {
        return db.sql("""
                SELECT d.file_id, d.width_px, d.height_px, d.raw_rgba_sha256, u.storage_key
                  FROM customization_decal_files d JOIN uploaded_files u ON u.id = d.file_id
                 WHERE d.owner_player_id = ? AND d.source_file_id = ? AND u.purged_at IS NULL
                """).params(playerId, sourceFileId)
                .query((rs, n) -> signedDecal(rs.getObject("file_id", UUID.class), rs.getInt("width_px"),
                        rs.getInt("height_px"), rs.getString("raw_rgba_sha256"), rs.getString("storage_key")))
                .optional();
    }

    private DecalResponse signedDecal(UUID fileId, int width, int height, String rawHash, String key) {
        return new DecalResponse(fileId, width, height, rawHash,
                storage.presignDownload(key, storageProperties.previewUrlTtl()).toString(),
                Instant.now().plus(storageProperties.previewUrlTtl()));
    }

    // --- cache artifact -----------------------------------------------------

    /**
     * 클라이언트가 합성한 1024x512 PNG 를 preset 의 side cache 로 연결한다.
     * 정본은 JSON 이고 이 PNG 는 언제든 다시 만들 수 있는 cache 다.
     */
    @Transactional
    public ArtifactResponse putArtifact(UUID playerId, UUID customizationId, String side, ArtifactRequest request) {
        if (!"left".equals(side) && !"right".equals(side)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "side 는 left · right 입니다.", "side", side);
        }
        if (request == null || request.version() == null || request.fileId() == null || request.rawRgbaSha256() == null) {
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "version · fileId · rawRgbaSha256 을 입력해 주세요.");
        }
        String bodyClass = request.bodyClass() == null ? "OPEN" : request.bodyClass();
        if (!ChassisFit.CLASSES.contains(bodyClass)) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "bodyClass 는 OPEN · KEI · SEDAN · SUV · SPORTS 입니다.",
                    "field", "bodyClass");
        }
        String realModel = request.realModel();
        if (realModel != null && !(chassisFit.knownModel(realModel) && bodyClass.equals(chassisFit.modelClass(realModel)))) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "realModel 은 그 차종의 실제 차 모델 열쇠여야 합니다.",
                    "field", "realModel");
        }
        String claimed = request.rawRgbaSha256().trim().toLowerCase(Locale.ROOT);
        if (!claimed.matches("[0-9a-f]{64}")) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "rawRgbaSha256 은 SHA-256 hex 입니다.",
                    "field", "rawRgbaSha256");
        }

        // 남의 preset 이면 파일을 보기 전에 404 다.
        store.requirePreset(playerId, customizationId);
        SourceFile source = requireCleanUpload(playerId, request.fileId(), false);
        var limits = contract.cacheArtifactLimits();
        int width = limits.path("width").asInt();
        int height = limits.path("height").asInt();
        long maxBytes = limits.path("maxBytes").asLong();
        if (!limits.path("mimeType").asString().equals(source.mimeType())) {
            throw unsupported("cache 는 PNG 여야 합니다.", "mimeType", source.mimeType());
        }
        if (source.sizeBytes() > maxBytes) {
            throw unsupported("cache PNG 가 너무 큽니다.", "maxBytes", maxBytes);
        }
        byte[] body = download(source, maxBytes);
        ImageProbe.Probed probed = probe(body, source);
        if (probed.widthPx() != width || probed.heightPx() != height) {
            throw unsupported("cache PNG 는 " + width + "x" + height + " 이어야 합니다.",
                    "width", probed.widthPx(), "height", probed.heightPx());
        }
        BufferedImage decoded = RgbaImages.decode(body)
                .orElseThrow(() -> unsupported("이미지를 읽을 수 없습니다.", "fileId", source.id()));
        String actual = RgbaImages.sha256(RgbaImages.rawRgba(decoded));
        if (!actual.equals(claimed)) {
            throw unsupported("raw RGBA 해시가 다릅니다.", "reason", "RAW_RGBA_SHA256_MISMATCH");
        }

        Preset preset = store.lockPreset(playerId, customizationId);
        Vehicle vehicle = store.requireVehicle(playerId, preset.vehicleAssetId());
        store.requireCustomizable(vehicle);
        if (preset.version() != request.version()) {
            throw ApiV1Exception.detailed(ErrorCode.VERSION_CONFLICT,
                    "다른 곳에서 먼저 바뀌었습니다. 최신 상태를 다시 받아 주세요.", "currentVersion", preset.version());
        }

        Instant now = Instant.now();
        // 같은 side 의 이전 cache 는 바로 정리되게 만료시킨다.
        db.sql("""
                UPDATE uploaded_files SET expires_at = ?
                 WHERE id IN (SELECT file_id FROM vehicle_customization_artifacts WHERE customization_id = ? AND side = ?)
                """).params(CustomizationStore.utc(now), preset.id(), side).update();
        db.sql("DELETE FROM vehicle_customization_artifacts WHERE customization_id = ? AND side = ?")
                .params(preset.id(), side).update();

        UUID fileId = UUID.randomUUID();
        String key = storage.customizationKey(playerId, fileId, "png");
        insertServerFile(fileId, playerId, "CUSTOMIZATION_PREVIEW", key, body, width, height, null);
        db.sql("""
                INSERT INTO vehicle_customization_artifacts (customization_id, side, template_version,
                                                             customization_version, raw_rgba_sha256, file_id, body_class, real_model)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """).params(preset.id(), side, preset.templateVersion(), preset.version(), actual, fileId, bodyClass, realModel)
                .update();
        storage.write(key, body, "image/png");
        if (preset.id().equals(vehicle.activeCustomizationId())) {
            // 장착 꾸미기의 스티커 그림이 생김 → 커밋 뒤 섬이 이 차 카드를 다시 보낸다 (다른 주민 화면의 스티커)
            events.publishEvent(new CustomizationService.CustomizationChanged(vehicle.id()));
        }
        return new ArtifactResponse(side, actual,
                storage.presignDownload(key, storageProperties.previewUrlTtl()).toString());
    }

    // --- 도움 ----------------------------------------------------------------

    /** 업로드 행의 checksum 과 실제 바이트가 같은지까지 본다. finalize 뒤 object 가 바뀌었으면 거부. */
    private byte[] download(SourceFile source, long maxBytes) {
        byte[] body;
        try {
            body = storage.read(source.storageKey(), maxBytes);
        } catch (IllegalStateException e) {
            throw unsupported("이미지가 너무 큽니다.", "maxBytes", maxBytes);
        }
        if (!RgbaImages.sha256(body).equals(source.checksum())) {
            throw unsupported("업로드 checksum 과 내용이 다릅니다.", "reason", "CHECKSUM_MISMATCH");
        }
        return body;
    }

    private static ImageProbe.Probed probe(byte[] body, SourceFile source) {
        ImageProbe.Probed probed = ImageProbe.probe(body)
                .orElseThrow(() -> unsupported("이미지 형식을 알 수 없습니다.", "fileId", source.id()));
        if (!probed.mimeType().equals(source.mimeType())) {
            throw unsupported("선언한 형식과 실제 형식이 다릅니다.", "mimeType", probed.mimeType());
        }
        return probed;
    }

    /** 서버가 만든 파일 행. 내용은 서버가 정했으므로 바로 CLEAN 이다. */
    private void insertServerFile(UUID fileId, UUID ownerId, String purpose, String key, byte[] body,
            int width, int height, Instant expiresAt) {
        Instant now = Instant.now();
        db.sql("""
                INSERT INTO uploaded_files (id, uploader_player_id, purpose, storage_key, mime_type, size_bytes, checksum,
                                            width_px, height_px, scan_status, created_at, finalized_at, expires_at)
                VALUES (?, ?, ?, ?, 'image/png', ?, ?, ?, ?, 'CLEAN', ?, ?, ?)
                """).params(fileId, ownerId, purpose, key, (long) body.length, RgbaImages.sha256(body), width, height,
                        CustomizationStore.utc(now), CustomizationStore.utc(now),
                        expiresAt == null ? null : CustomizationStore.utc(expiresAt)).update();
    }

    private static ApiV1Exception unsupported(String message, Object... details) {
        return ApiV1Exception.detailed(ErrorCode.UNSUPPORTED_IMAGE, message, details);
    }
}
