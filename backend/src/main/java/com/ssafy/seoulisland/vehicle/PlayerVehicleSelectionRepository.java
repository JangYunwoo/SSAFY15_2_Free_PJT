package com.ssafy.seoulisland.vehicle;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** 월드별 현재 자동차 선택 저장소 */
public interface PlayerVehicleSelectionRepository extends JpaRepository<PlayerVehicleSelection, UUID> {

    /** 플레이어가 그 월드에서 타고 있는 차 (uq_player_vehicle_selection) */
    Optional<PlayerVehicleSelection> findByPlayerIdAndWorldId(UUID playerId, UUID worldId);

    /**
     * 월드별 활성 차량 지정 (있으면 바꾸고 없으면 만든다).
     *
     * <p>"찾아보고 없으면 INSERT" 를 두 요청이 동시에 하면 둘 다 없다고 보고 INSERT 해서 한쪽이
     * {@code uq_player_vehicle_selection} 위반(500)으로 끝난다. 한 문장 upsert 로 DB 가 순서를 정한다.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = """
            INSERT INTO player_vehicle_selections (player_id, world_id, vehicle_asset_id, updated_at)
            VALUES (:playerId, :worldId, :assetId, :now)
            ON CONFLICT (player_id, world_id)
            DO UPDATE SET vehicle_asset_id = EXCLUDED.vehicle_asset_id, updated_at = EXCLUDED.updated_at
            """, nativeQuery = true)
    int upsert(@Param("playerId") UUID playerId, @Param("worldId") UUID worldId,
            @Param("assetId") UUID assetId, @Param("now") Instant now);

    /** 어떤 자산이 어디에서 선택되어 있는지 — 소각·이전 전에 확인한다 */
    List<PlayerVehicleSelection> findByVehicleAssetId(UUID vehicleAssetId);
}
