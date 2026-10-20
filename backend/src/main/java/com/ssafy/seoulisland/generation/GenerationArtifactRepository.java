package com.ssafy.seoulisland.generation;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import jakarta.persistence.LockModeType;

/** 생성 결과물 저장소 */
public interface GenerationArtifactRepository extends JpaRepository<GenerationArtifact, UUID> {

    /** 저장 트랜잭션의 두 번째 잠금 (작업 다음, 지갑 앞). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from GenerationArtifact a where a.generationJob.id = :jobId")
    Optional<GenerationArtifact> findByJobIdForUpdate(@Param("jobId") UUID jobId);

    /** 한 작업에 결과물은 하나뿐이다 (uq_generation_artifact_job) */
    Optional<GenerationArtifact> findByGenerationJobId(UUID generationJobId);

    /** 상태 조회용. 미리보기 서명에 필요한 모델·썸네일 파일을 함께 읽는다. */
    @Query("select a from GenerationArtifact a left join fetch a.modelFile left join fetch a.thumbnailFile"
            + " where a.generationJob.id = :jobId")
    Optional<GenerationArtifact> findWithFilesByJobId(@Param("jobId") UUID jobId);

    /** 보존 만료 정리용. expires_at 이 NULL 인 영구 결과물은 조건에서 빠진다. */
    List<GenerationArtifact> findByExpiresAtBefore(Instant cutoff);
}
