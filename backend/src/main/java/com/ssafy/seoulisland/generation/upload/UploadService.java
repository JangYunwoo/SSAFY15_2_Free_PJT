package com.ssafy.seoulisland.generation.upload;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.config.GenerationProperties;
import com.ssafy.seoulisland.generation.FilePurpose;
import com.ssafy.seoulisland.generation.ScanStatus;
import com.ssafy.seoulisland.generation.UploadedFile;
import com.ssafy.seoulisland.generation.UploadedFileRepository;
import com.ssafy.seoulisland.generation.upload.UploadDtos.FinalizeResponse;
import com.ssafy.seoulisland.generation.upload.UploadDtos.PresignRequest;
import com.ssafy.seoulisland.generation.upload.UploadDtos.PresignResponse;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.identity.GamePlayerRepository;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.PresignedUpload;
import com.ssafy.seoulisland.storage.StoredObject;

/**
 * 생성 입력 이미지 업로드.
 *
 * <p>흐름은 presign → 클라이언트가 스토리지로 직접 PUT → finalize 다.
 * 이미지 바이트는 API 서버를 거치지 않는다.
 *
 * <p><b>finalize 가 이 단계의 핵심이다.</b> presign 때 클라이언트가 "말한" 값은 하나도 믿지 않고,
 * 스토리지에 실제로 올라간 object 의 크기 · 내용 해시 · 실제 이미지 형식 · 해상도를 다시 읽어
 * 대조한 뒤에만 {@code CLEAN} 으로 올린다. 하나라도 어긋나면 {@code REJECTED} 로 남긴다.
 * {@code CLEAN} 파일만 생성 작업 입력으로 쓸 수 있다 (docs/mvp.md:972).
 */
@Service
public class UploadService {

    /** 사용자가 직접 올릴 수 있는 형식. 선언값과 실제 바이트가 둘 다 이 안에 있어야 한다. */
    private static final Map<String, String> ALLOWED_TYPES = Map.of(
            "image/png", "png",
            "image/jpeg", "jpg",
            "image/webp", "webp");

    private final UploadedFileRepository files;
    private final GamePlayerRepository players;
    private final ObjectStorage storage;
    private final GenerationProperties generation;

    public UploadService(UploadedFileRepository files, GamePlayerRepository players,
            ObjectStorage storage, GenerationProperties generation) {
        this.files = files;
        this.players = players;
        this.storage = storage;
        this.generation = generation;
    }

    /**
     * 업로드 티켓 발급. 이 시점의 파일은 {@code PENDING} 이고 아직 아무 데도 쓸 수 없다.
     *
     * <p>선언한 MIME · 크기가 presigned URL 서명에 묶이므로, 다른 타입이나 다른 크기로는
     * 애초에 스토리지가 PUT 을 받아 주지 않는다. finalize 의 재검증은 그 위에 한 겹 더 두는 것이다.
     */
    @Transactional
    public PresignResponse presign(UUID playerId, PresignRequest request) {
        String mimeType = normalize(request.mimeType());
        String extension = ALLOWED_TYPES.get(mimeType);
        if (extension == null) {
            throw ApiV1Exception.detailed(ErrorCode.UNSUPPORTED_FILE,
                    "PNG · JPEG · WebP 이미지만 올릴 수 있습니다.",
                    "mimeType", mimeType,
                    "allowed", ALLOWED_TYPES.keySet());
        }
        if (request.sizeBytes() > generation.maxImageBytes()) {
            throw ApiV1Exception.detailed(ErrorCode.UNSUPPORTED_FILE,
                    "이미지 한 장은 %dMB 까지 올릴 수 있습니다.".formatted(generation.maxImageBytes() / 1024 / 1024),
                    "sizeBytes", request.sizeBytes(),
                    "maxImageBytes", generation.maxImageBytes());
        }

        GamePlayer uploader = players.findById(playerId).orElseThrow(ApiV1Exception::notFound);
        Instant retentionExpiresAt = Instant.now().plus(generation.retention());

        // 스토리지 키는 행 id 와 별개의 난수를 쓴다. 행 id 는 Hibernate 가 INSERT 때 정하므로
        // 그 전에 키를 만들 수 없고, 키는 "소유자 범위 + 추측 불가"면 충분하다.
        // 행과 object 의 연결은 storage_key UNIQUE 가 보장한다.
        UUID objectId = UUID.randomUUID();
        String storageKey = storage.sourceKey(playerId, objectId, extension);

        UploadedFile file = new UploadedFile(uploader, FilePurpose.GENERATION_SOURCE, storageKey, retentionExpiresAt);
        file.declareExpected(mimeType, request.sizeBytes(), request.checksum());
        files.save(file);

        PresignedUpload upload = storage.presignUpload(storageKey, mimeType, request.sizeBytes());
        return new PresignResponse(
                file.getId(),
                upload.url(),
                upload.method(),
                upload.requiredHeaders(),
                upload.expiresAt(),
                retentionExpiresAt);
    }

    /**
     * 업로드 완료 보고. 스토리지의 실제 object 와 대조한다.
     *
     * <p>이미 끝난 파일을 다시 부르면 상태를 바꾸지 않고 그대로 돌려준다(중복 finalize 안전).
     * 단, 한 번 {@code REJECTED} 된 파일은 다시 검사하지 않는다 — 같은 키에 다른 내용을 올려
     * 거부를 우회하는 길을 열어 주지 않기 위해서다.
     */
    @Transactional
    public FinalizeResponse finalizeUpload(UUID playerId, UUID fileId) {
        UploadedFile file = files.findByIdAndUploaderPlayerId(fileId, playerId)
                .orElseThrow(ApiV1Exception::notFound);

        if (file.isFinalized()) {
            if (file.getScanStatus() == ScanStatus.REJECTED) {
                throw ApiV1Exception.detailed(ErrorCode.ALREADY_FINALIZED,
                        "이미 거부된 파일입니다. 새로 올려 주세요.",
                        "fileId", fileId,
                        "rejectReason", String.valueOf(file.getRejectReason()));
            }
            return toResponse(file);
        }

        Optional<StoredObject> stored = storage.head(file.getStorageKey());
        if (stored.isEmpty()) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION,
                    "아직 업로드되지 않았습니다. presign 으로 받은 주소로 파일을 올린 뒤 다시 요청해 주세요.");
        }

        long actualSize = stored.get().sizeBytes();
        Instant now = Instant.now();

        if (actualSize > generation.maxImageBytes()) {
            return reject(file, "크기 상한 초과", now);
        }
        if (file.getSizeBytes() != null && actualSize != file.getSizeBytes()) {
            return reject(file, "선언한 크기와 실제 크기가 다름", now);
        }

        byte[] body = storage.read(file.getStorageKey(), generation.maxImageBytes());
        String actualChecksum = sha256(body);
        if (!actualChecksum.equals(file.getChecksum())) {
            return reject(file, "선언한 checksum 과 실제 내용이 다름", now);
        }

        Optional<ImageProbe.Probed> probed = ImageProbe.probe(body);
        if (probed.isEmpty()) {
            return reject(file, "PNG · JPEG · WebP 이미지가 아님", now);
        }
        ImageProbe.Probed image = probed.get();
        if (!image.mimeType().equals(file.getMimeType())) {
            return reject(file, "선언한 형식과 실제 형식이 다름", now);
        }
        if (image.pixels() > generation.maxImagePixels()) {
            return reject(file, "해상도 상한 초과", now);
        }
        // 너무 작은 그림은 차 윤곽을 읽을 수 없다. 생성 대기열과 GPU 를 쓰기 전에 여기서 돌려보낸다.
        if (image.widthPx() < generation.minImageSidePx() || image.heightPx() < generation.minImageSidePx()) {
            return reject(file, "해상도가 너무 작음 (가로·세로 %dpx 이상)".formatted(generation.minImageSidePx()), now);
        }

        file.markClean(image.mimeType(), actualSize, actualChecksum, image.widthPx(), image.heightPx(), now);
        return toResponse(file);
    }

    private FinalizeResponse reject(UploadedFile file, String reason, Instant now) {
        file.markRejected(reason, now);
        return toResponse(file);
    }

    private static FinalizeResponse toResponse(UploadedFile file) {
        return new FinalizeResponse(
                file.getId(),
                file.getScanStatus(),
                file.getMimeType(),
                file.getSizeBytes(),
                file.getWidthPx(),
                file.getHeightPx(),
                file.getExpiresAt(),
                file.getRejectReason());
    }

    private static String normalize(String mimeType) {
        if (mimeType == null) {
            return "";
        }
        int parameterStart = mimeType.indexOf(';');
        String bare = parameterStart < 0 ? mimeType : mimeType.substring(0, parameterStart);
        return bare.trim().toLowerCase(java.util.Locale.ROOT);
    }

    private static String sha256(byte[] body) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(body));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 을 쓸 수 없습니다", e);
        }
    }
}
