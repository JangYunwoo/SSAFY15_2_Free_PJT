package com.ssafy.seoulisland.vehicle;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** 월드별 현재 자동차 선택 저장소 */
public interface PlayerVehicleSelectionRepository extends JpaRepository<PlayerVehicleSelection, UUID> {

    /** 플레이어가 그 월드에서 타고 있는 차 (uq_player_vehicle_selection) */
    Optional<PlayerVehicleSelection> findByPlayerIdAndWorldId(UUID playerId, UUID worldId);

    /** 어떤 자산이 어디에서 선택되어 있는지 — 소각·이전 전에 확인한다 */
    List<PlayerVehicleSelection> findByVehicleAssetId(UUID vehicleAssetId);
}
