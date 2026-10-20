package com.ssafy.seoulisland.generation;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** 생성 입력 이미지 저장소 */
public interface GenerationJobInputRepository extends JpaRepository<GenerationJobInput, UUID> {

    /** 작업의 입력 이미지를 방향 순으로 모두 가져온다 */
    List<GenerationJobInput> findByGenerationJobIdOrderByViewRole(UUID generationJobId);
}
