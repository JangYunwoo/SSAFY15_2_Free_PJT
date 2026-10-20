package com.ssafy.seoulisland.vehicle;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** 자동차 인스턴스 저장소. PK 가 owned_assets.id 다. */
public interface VehicleInstanceRepository extends JpaRepository<VehicleInstance, UUID> {

    Optional<VehicleInstance> findByOwnedAssetId(UUID ownedAssetId);
}
