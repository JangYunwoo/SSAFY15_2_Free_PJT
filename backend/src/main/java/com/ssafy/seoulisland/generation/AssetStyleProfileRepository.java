package com.ssafy.seoulisland.generation;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** 스타일 프로필 저장소 */
public interface AssetStyleProfileRepository extends JpaRepository<AssetStyleProfile, UUID> {

    /** 같은 code 중 해당 상태의 최신 버전 (현행본 조회) */
    Optional<AssetStyleProfile> findFirstByCodeAndStatusOrderByVersionDesc(String code, DefinitionStatus status);
}
