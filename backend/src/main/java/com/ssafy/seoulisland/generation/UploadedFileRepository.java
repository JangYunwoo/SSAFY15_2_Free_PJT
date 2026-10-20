package com.ssafy.seoulisland.generation;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** 업로드 파일 저장소. 조회는 항상 소유자(uploader)로 범위를 좁혀 남의 파일에 닿지 않게 한다. */
public interface UploadedFileRepository extends JpaRepository<UploadedFile, UUID> {

    /** 본인이 올린 파일만 집는다 */
    Optional<UploadedFile> findByIdAndUploaderPlayerId(UUID id, UUID uploaderPlayerId);

    /** 생성 요청의 입력 이미지 여러 장을 한 번에 검증할 때 쓴다 */
    List<UploadedFile> findByIdInAndUploaderPlayerId(Collection<UUID> ids, UUID uploaderPlayerId);

    /** 보존 만료 정리용. expires_at 이 NULL 인 영구 파일은 조건에서 빠진다. */
    List<UploadedFile> findByExpiresAtBefore(Instant cutoff);

    /**
     * 아직 지우지 않은 만료 파일. 구매로 영구 승격된 파일(expires_at IS NULL)과
     * 이미 지운 파일은 조건에서 빠진다.
     */
    List<UploadedFile> findByExpiresAtBeforeAndPurgedAtIsNull(Instant cutoff);
}
