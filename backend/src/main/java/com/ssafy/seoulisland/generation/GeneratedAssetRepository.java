package com.ssafy.seoulisland.generation;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** 저장(결제)된 생성 자산 저장소. PK 가 owned_assets.id 다. */
public interface GeneratedAssetRepository extends JpaRepository<GeneratedAsset, UUID> {

    /** 같은 작업 결과를 두 번 사지 못하게 막는다 (uq_generated_asset_job) */
    boolean existsByGenerationJobId(UUID generationJobId);

    Optional<GeneratedAsset> findByGenerationJobId(UUID generationJobId);
}
