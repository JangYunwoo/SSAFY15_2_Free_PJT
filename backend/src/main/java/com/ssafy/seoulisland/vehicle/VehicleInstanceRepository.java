package com.ssafy.seoulisland.vehicle;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** 자동차 인스턴스 저장소. PK 가 owned_assets.id 다. */
public interface VehicleInstanceRepository extends JpaRepository<VehicleInstance, UUID> {

    Optional<VehicleInstance> findByOwnedAssetId(UUID ownedAssetId);

    /** 목록 한 페이지의 차량 템플릿을 한 번에. */
    @Query("select v from VehicleInstance v join fetch v.vehicleTemplate where v.ownedAssetId in :assetIds")
    List<VehicleInstance> findWithTemplateByAssetIds(@Param("assetIds") Collection<UUID> assetIds);
}
