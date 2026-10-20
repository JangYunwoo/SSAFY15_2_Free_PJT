package com.ssafy.seoulisland.generation;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** 생성 입력 이미지 저장소 */
public interface GenerationJobInputRepository extends JpaRepository<GenerationJobInput, UUID> {

    /** 작업의 입력 이미지를 방향 순으로 모두 가져온다 */
    List<GenerationJobInput> findByGenerationJobIdOrderByViewRole(UUID generationJobId);

    /** 상태 조회용. 파일까지 한 번에 읽어 입력 장수만큼 지연 로딩이 나가지 않게 한다 (N+1). */
    @Query("select i from GenerationJobInput i join fetch i.uploadedFile"
            + " where i.generationJob.id = :jobId order by i.viewRole")
    List<GenerationJobInput> findWithFilesByJobId(@Param("jobId") UUID jobId);
}
