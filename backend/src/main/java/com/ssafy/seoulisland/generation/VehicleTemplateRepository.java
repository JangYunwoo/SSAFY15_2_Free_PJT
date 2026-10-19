package com.ssafy.seoulisland.generation;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** 차량 기능 템플릿 저장소 */
public interface VehicleTemplateRepository extends JpaRepository<VehicleTemplate, UUID> {

    /** 자산에 고정된 특정 버전을 그대로 집는다 */
    Optional<VehicleTemplate> findByCodeAndVersion(String code, int version);

    /** 같은 code 중 해당 상태의 최신 버전 (현행본 조회) */
    Optional<VehicleTemplate> findFirstByCodeAndStatusOrderByVersionDesc(String code, DefinitionStatus status);

    List<VehicleTemplate> findByStatus(DefinitionStatus status);
}
