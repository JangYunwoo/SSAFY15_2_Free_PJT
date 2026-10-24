package com.ssafy.seoulisland.storage;

import java.io.IOException;
import java.net.URI;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

import org.springframework.stereotype.Component;

import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectResponse;
import software.amazon.awssdk.services.s3.model.HeadObjectRequest;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest;
import software.amazon.awssdk.services.s3.presigner.model.PresignedGetObjectRequest;
import software.amazon.awssdk.services.s3.presigner.model.PresignedPutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.model.PutObjectPresignRequest;

/**
 * AWS SDK v2 기반 {@link ObjectStorage} 구현. 로컬은 MinIO, 배포는 S3 호환 스토리지.
 *
 * <p>오류 메시지에는 storageKey 를 넣지 않는다. 키 자체가 접근 수단이라 로그로 새면 안 된다.
 */
@Component
public class S3ObjectStorage implements ObjectStorage {

    /** 확장자를 못 믿을 때 쓰는 기본값. 키에 사용자 문자열을 넣지 않기 위한 안전장치. */
    private static final String FALLBACK_EXTENSION = "bin";
    private static final int MAX_EXTENSION_LENGTH = 8;

    private final S3Client s3;
    private final S3Presigner presigner;
    private final StorageProperties properties;

    public S3ObjectStorage(S3Client s3, S3Presigner presigner, StorageProperties properties) {
        this.s3 = s3;
        this.presigner = presigner;
        this.properties = properties;
    }

    @Override
    public PresignedUpload presignUpload(String storageKey, String contentType, long contentLength) {
        String key = requireManagedKey(storageKey);
        if (contentType == null || contentType.isBlank()) {
            throw new IllegalArgumentException("contentType 이 비어 있습니다");
        }
        if (contentLength <= 0) {
            throw new IllegalArgumentException("contentLength 는 1 이상이어야 합니다");
        }

        // Content-Type · Content-Length 를 서명에 묶어두면 클라이언트가 다른 크기·타입을 올릴 수 없다.
        PutObjectRequest put = PutObjectRequest.builder()
                .bucket(properties.bucket())
                .key(key)
                .contentType(contentType)
                .contentLength(contentLength)
                .build();
        PresignedPutObjectRequest presigned = presigner.presignPutObject(PutObjectPresignRequest.builder()
                .signatureDuration(properties.uploadUrlTtl())
                .putObjectRequest(put)
                .build());

        Map<String, String> requiredHeaders = new LinkedHashMap<>();
        presigned.signedHeaders().forEach((name, values) -> {
            // Host 는 HTTP 클라이언트가 알아서 붙인다.
            if (!"host".equalsIgnoreCase(name) && values != null && !values.isEmpty()) {
                requiredHeaders.put(name, String.join(", ", values));
            }
        });
        putIfMissing(requiredHeaders, "Content-Type", contentType);
        putIfMissing(requiredHeaders, "Content-Length", Long.toString(contentLength));

        return new PresignedUpload(
                fileIdOf(key),
                URI.create(presigned.url().toExternalForm()),
                presigned.httpRequest().method().name(),
                requiredHeaders,
                presigned.expiration());
    }

    @Override
    public PresignedUpload presignUpload(String storageKey, String contentType) {
        String key = requireManagedKey(storageKey);
        if (contentType == null || contentType.isBlank()) {
            throw new IllegalArgumentException("contentType 이 비어 있습니다");
        }

        // 크기를 서명에 묶지 않는 판. worker 가 GLB 를 만들기 전에는 바이트 수를 알 수 없다.
        // 사용자 업로드와 달리 이쪽은 (1) 서비스 자격으로만 받는 티켓이고,
        // (2) 키가 해당 작업 경로로 제한되며, (3) 올라온 뒤 서버가 GLB 를 직접 검사하므로
        // 크기 바인딩이 없어도 신뢰 경계가 무너지지 않는다.
        PutObjectRequest put = PutObjectRequest.builder()
                .bucket(properties.bucket())
                .key(key)
                .contentType(contentType)
                .build();
        PresignedPutObjectRequest presigned = presigner.presignPutObject(PutObjectPresignRequest.builder()
                .signatureDuration(properties.uploadUrlTtl())
                .putObjectRequest(put)
                .build());

        Map<String, String> requiredHeaders = new LinkedHashMap<>();
        presigned.signedHeaders().forEach((name, values) -> {
            if (!"host".equalsIgnoreCase(name) && values != null && !values.isEmpty()) {
                requiredHeaders.put(name, String.join(", ", values));
            }
        });
        putIfMissing(requiredHeaders, "Content-Type", contentType);

        return new PresignedUpload(
                fileIdOf(key),
                URI.create(presigned.url().toExternalForm()),
                presigned.httpRequest().method().name(),
                requiredHeaders,
                presigned.expiration());
    }

    @Override
    public URI presignDownload(String storageKey, Duration ttl) {
        String key = requireManagedKey(storageKey);
        GetObjectRequest get = GetObjectRequest.builder()
                .bucket(properties.bucket())
                .key(key)
                .build();
        PresignedGetObjectRequest presigned = presigner.presignGetObject(GetObjectPresignRequest.builder()
                .signatureDuration(boundedPreviewTtl(ttl))
                .getObjectRequest(get)
                .build());
        // presigner 는 public-endpoint 로 서명되어 있어(StorageConfig) URL Host 가 곧 공개 주소다.
        return URI.create(presigned.url().toExternalForm());
    }

    @Override
    public Optional<StoredObject> head(String storageKey) {
        String key = requireManagedKey(storageKey);
        try {
            HeadObjectResponse response = s3.headObject(HeadObjectRequest.builder()
                    .bucket(properties.bucket())
                    .key(key)
                    .build());
            long size = response.contentLength() == null ? 0L : response.contentLength();
            return Optional.of(new StoredObject(key, size, response.contentType(), response.eTag()));
        } catch (NoSuchKeyException e) {
            return Optional.empty();
        } catch (S3Exception e) {
            if (e.statusCode() == 404) {
                return Optional.empty();
            }
            throw unavailable("오브젝트 스토리지 조회에 실패했습니다", e);
        } catch (SdkException e) {
            throw unavailable("오브젝트 스토리지 조회에 실패했습니다", e);
        }
    }

    @Override
    public byte[] read(String storageKey, long maxBytes) {
        String key = requireManagedKey(storageKey);
        if (maxBytes <= 0) {
            throw new IllegalArgumentException("maxBytes 는 1 이상이어야 합니다");
        }
        GetObjectRequest get = GetObjectRequest.builder()
                .bucket(properties.bucket())
                .key(key)
                .build();
        try (ResponseInputStream<GetObjectResponse> in = s3.getObject(get)) {
            Long declared = in.response().contentLength();
            if (declared != null && declared > maxBytes) {
                in.abort();
                throw new IllegalStateException("오브젝트가 허용 크기를 초과했습니다: " + declared + " > " + maxBytes);
            }
            // 선언된 길이를 믿지 않고 한 바이트 더 읽어 실제로도 한도를 넘지 않았는지 확인한다.
            int cap = (int) Math.min(maxBytes, Integer.MAX_VALUE - 8L);
            byte[] body = in.readNBytes(cap + 1);
            if (body.length > maxBytes) {
                throw new IllegalStateException("오브젝트가 허용 크기를 초과했습니다: > " + maxBytes);
            }
            return body;
        } catch (NoSuchKeyException e) {
            throw new IllegalStateException("오브젝트가 존재하지 않습니다", e);
        } catch (SdkException e) {
            throw unavailable("오브젝트를 읽지 못했습니다", e);
        } catch (IOException e) {
            throw unavailable("오브젝트를 읽지 못했습니다", e);
        }
    }

    @Override
    public void write(String storageKey, byte[] body, String contentType) {
        String key = requireManagedKey(storageKey);
        Objects.requireNonNull(body, "body");
        PutObjectRequest.Builder put = PutObjectRequest.builder()
                .bucket(properties.bucket())
                .key(key)
                .contentLength((long) body.length);
        if (contentType != null && !contentType.isBlank()) {
            put.contentType(contentType);
        }
        try {
            s3.putObject(put.build(), RequestBody.fromBytes(body));
        } catch (SdkException e) {
            throw unavailable("오브젝트를 쓰지 못했습니다", e);
        }
    }

    @Override
    public void delete(String storageKey) {
        String key = requireManagedKey(storageKey);
        try {
            s3.deleteObject(DeleteObjectRequest.builder()
                    .bucket(properties.bucket())
                    .key(key)
                    .build());
        } catch (NoSuchKeyException e) {
            // 이미 없으면 지운 것과 같다.
        } catch (SdkException e) {
            throw unavailable("오브젝트를 지우지 못했습니다", e);
        }
    }

    /**
     * SDK 예외를 "지금 스토리지가 없다"로 바꾼다.
     *
     * <p>{@code NoSuchKeyException} 처럼 상태를 뜻하는 것은 호출부에서 먼저 걸러 내고,
     * 연결 실패·5xx·타임아웃만 여기로 온다. 그래야 "파일이 없다"와 "저장소가 없다"가
     * 서로 다른 응답으로 나간다.
     */
    private static ObjectStorageUnavailableException unavailable(String message, Throwable cause) {
        return new ObjectStorageUnavailableException(message, cause);
    }

    @Override
    public String sourceKey(UUID playerId, UUID fileId, String extension) {
        return key(properties.sourcePrefix(), playerId, fileId, extension);
    }

    @Override
    public String resultKey(UUID jobId, UUID fileId, String extension) {
        return key(properties.resultPrefix(), jobId, fileId, extension);
    }

    @Override
    public String thumbnailKey(UUID jobId, UUID fileId, String extension) {
        return key(properties.thumbnailPrefix(), jobId, fileId, extension);
    }

    @Override
    public String customizationKey(UUID playerId, UUID fileId, String extension) {
        // resultPrefix 아래라 requireManagedKey 의 관리 영역 검사를 그대로 통과한다.
        return key(properties.resultPrefix() + "/customization", playerId, fileId, extension);
    }

    @Override
    public String feedbackKey(UUID playerId, UUID fileId, String extension) {
        return key(properties.sourcePrefix() + "/feedback", playerId, fileId, extension);
    }

    /** {@code prefix/{ownerOrJobId}/{fileId}.{ext}} — 사용자 입력 문자열은 한 조각도 들어가지 않는다. */
    private String key(String prefix, UUID ownerId, UUID fileId, String extension) {
        Objects.requireNonNull(ownerId, "ownerId");
        Objects.requireNonNull(fileId, "fileId");
        return prefix + '/' + ownerId + '/' + fileId + '.' + sanitizeExtension(extension);
    }

    /** 우리가 만든 키인지 확인한다. 임의의 키를 presign 해 남의 영역을 건드리는 걸 막는다. */
    private String requireManagedKey(String storageKey) {
        if (storageKey == null || storageKey.isBlank()) {
            throw new IllegalArgumentException("storageKey 가 비어 있습니다");
        }
        String key = storageKey.trim();
        if (key.contains("..") || key.startsWith("/")) {
            throw new IllegalArgumentException("허용되지 않는 storageKey 형식입니다");
        }
        if (!startsWithPrefix(key, properties.sourcePrefix())
                && !startsWithPrefix(key, properties.resultPrefix())
                && !startsWithPrefix(key, properties.thumbnailPrefix())) {
            throw new IllegalArgumentException("관리 대상이 아닌 storageKey 입니다");
        }
        return key;
    }

    private static boolean startsWithPrefix(String key, String prefix) {
        return key.startsWith(prefix + '/') && key.length() > prefix.length() + 1;
    }

    /** 키의 마지막 조각이 곧 fileId 다. */
    private static UUID fileIdOf(String key) {
        String name = key.substring(key.lastIndexOf('/') + 1);
        int dot = name.lastIndexOf('.');
        String raw = dot < 0 ? name : name.substring(0, dot);
        try {
            return UUID.fromString(raw);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("storageKey 에서 fileId 를 찾지 못했습니다", e);
        }
    }

    /** 영숫자 8자 이하만 확장자로 인정하고, 나머지는 bin 으로 떨어뜨린다. */
    private static String sanitizeExtension(String extension) {
        if (extension == null) {
            return FALLBACK_EXTENSION;
        }
        String ext = extension.startsWith(".") ? extension.substring(1) : extension;
        ext = ext.trim().toLowerCase(Locale.ROOT);
        if (ext.isEmpty() || ext.length() > MAX_EXTENSION_LENGTH) {
            return FALLBACK_EXTENSION;
        }
        for (int i = 0; i < ext.length(); i++) {
            char c = ext.charAt(i);
            boolean allowed = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9');
            if (!allowed) {
                return FALLBACK_EXTENSION;
            }
        }
        return ext;
    }

    /** 미리보기 URL 은 설정된 preview-url-ttl 을 넘길 수 없다. */
    private Duration boundedPreviewTtl(Duration ttl) {
        Duration max = properties.previewUrlTtl();
        if (ttl == null || ttl.isZero() || ttl.isNegative() || ttl.compareTo(max) > 0) {
            return max;
        }
        return ttl;
    }

    private static void putIfMissing(Map<String, String> headers, String name, String value) {
        for (String existing : headers.keySet()) {
            if (existing.equalsIgnoreCase(name)) {
                return;
            }
        }
        headers.put(name, value);
    }
}
