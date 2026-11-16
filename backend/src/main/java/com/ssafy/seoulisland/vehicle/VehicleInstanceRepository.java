package com.ssafy.seoulisland.vehicle;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** 자동차 인스턴스 저장소. PK 가 owned_assets.id 다. */
public interface VehicleInstanceRepository extends JpaRepository<VehicleInstance, UUID> {

    Optional<VehicleInstance> findByOwnedAssetId(UUID ownedAssetId);

    /** 목록 한 페이지의 차량 템플릿을 한 번에. */
    @Query("select v from VehicleInstance v join fetch v.vehicleTemplate where v.ownedAssetId in :assetIds")
    List<VehicleInstance> findWithTemplateByAssetIds(@Param("assetIds") Collection<UUID> assetIds);

    /**
     * 외형 compare-and-set. 리비전이 기대값과 같고, 지금도 그 플레이어가 가진 ACTIVE 자동차이고,
     * (칠할 때만) 검증된 도색 능력이 있을 때만 한 줄을 바꾼다. 0 이면 호출한 쪽이 이유를 다시 가린다.
     * 바퀴 방식만 바꾸는 저장(paints=false)은 도색 능력과 상관없다.
     *
     * <p>소유·상태·능력을 같은 문장에 넣는 이유: 미리 확인한 뒤 갱신하는 사이에 거래로 주인이 바뀌어도
     * 남의 차 색을 바꾸지 못하게 하려는 것이다.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = """
            UPDATE vehicle_instances vi
               SET appearance_config_json = CAST(:appearance AS jsonb),
                   appearance_revision = vi.appearance_revision + 1
              FROM owned_assets oa
             WHERE vi.owned_asset_id = :assetId
               AND oa.id = vi.owned_asset_id
               AND oa.owner_player_id = :playerId
               AND oa.asset_type = 'VEHICLE'
               AND oa.lifecycle_status = 'ACTIVE'
               AND (NOT :paints OR vi.appearance_capability_json ->> 'primaryPaint' IN ('vertex-weight-v1','material-role-v1','material-slot-v1'))
               AND vi.appearance_revision = :expectedRevision
            """, nativeQuery = true)
    int compareAndSetAppearance(@Param("assetId") UUID assetId, @Param("playerId") UUID playerId,
            @Param("expectedRevision") long expectedRevision, @Param("appearance") String appearance,
            @Param("paints") boolean paints);
}
