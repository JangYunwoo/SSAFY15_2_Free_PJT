package com.ssafy.seoulisland.storage;

import java.net.URI;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

/**
 * 오브젝트 스토리지 포트. 애플리케이션 코드는 이 인터페이스만 보고,
 * S3/MinIO 같은 구현은 {@link S3ObjectStorage} 안에만 둔다. (공급자 교체 시 구현체만 바꾸면 된다)
 *
 * <p>storageKey 는 반드시 아래 세 빌더로만 만든다. 사용자가 보낸 파일 이름은 키에 섞지 않으며,
 * 키에 소유자(playerId)나 작업(jobId) 식별자를 넣어 키가 새어나가도 남의 영역에 닿지 못하게 한다.
 */
public interface ObjectStorage {

    /**
     * 업로드용 presigned PUT URL 을 발급한다. 유효 기간은 {@code app.storage.upload-url-ttl} 로 제한된다.
     *
     * @param storageKey    세 키 빌더가 만든 키
     * @param contentType   허용할 Content-Type (서명에 묶인다)
     * @param contentLength 허용할 바이트 수 (서명에 묶인다)
     * @return 클라이언트가 그대로 써야 하는 URL · 메서드 · 헤더
     */
    PresignedUpload presignUpload(String storageKey, String contentType, long contentLength);

    /**
     * 크기를 모르는 결과물용 presigned PUT URL. worker 가 GLB 를 만들기 전에는 바이트 수를
     * 알 수 없어 길이를 서명에 묶지 못한다.
     *
     * <p>사용자 업로드에는 쓰지 않는다. 이 티켓은 서비스 자격(worker)에게만 나가고,
     * 키가 해당 작업 경로로 제한되며, 올라온 뒤 서버가 내용을 직접 검사한다.
     */
    PresignedUpload presignUpload(String storageKey, String contentType);

    /**
     * 미리보기용 presigned GET URL 을 발급한다.
     *
     * @param ttl 요청 유효 기간. {@code app.storage.preview-url-ttl} 을 넘으면 그 값으로 잘린다.
     */
    URI presignDownload(String storageKey, Duration ttl);

    /** 스토리지에 실제로 올라간 오브젝트의 크기·타입·etag. 없으면 빈 값. */
    Optional<StoredObject> head(String storageKey);

    /**
     * 오브젝트를 메모리로 읽는다.
     *
     * @throws IllegalStateException 오브젝트가 {@code maxBytes} 보다 클 때
     */
    byte[] read(String storageKey, long maxBytes);

    /** 오브젝트를 쓴다(덮어쓴다). */
    void write(String storageKey, byte[] body, String contentType);

    /** 오브젝트를 지운다. 없으면 조용히 넘어간다. */
    void delete(String storageKey);

    /** 사용자가 올린 원본 이미지 키. */
    String sourceKey(UUID playerId, UUID fileId, String extension);

    /** worker 가 만든 결과물(glb 등) 키. */
    String resultKey(UUID jobId, UUID fileId, String extension);

    /** 결과물 썸네일 키. */
    String thumbnailKey(UUID jobId, UUID fileId, String extension);

    /**
     * 서버가 만든 차량 꾸미기 파일(decal derivative · 합성 PNG cache) 키.
     * 결과물 영역 아래 {@code customization/{playerId}/} 로 분리한다.
     */
    String customizationKey(UUID playerId, UUID fileId, String extension);

    /** 버그 · 의견 스크린샷 키. 원본 영역 아래 {@code feedback/{playerId}/} 로 분리한다. */
    String feedbackKey(UUID playerId, UUID fileId, String extension);
}
