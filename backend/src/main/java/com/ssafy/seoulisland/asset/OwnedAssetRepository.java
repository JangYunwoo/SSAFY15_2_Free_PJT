package com.ssafy.seoulisland.asset;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface OwnedAssetRepository extends JpaRepository<OwnedAsset, UUID> {

    /** 내 자산 목록. {@code ix_owned_assets_owner_type} 인덱스 순서와 같다. */
    List<OwnedAsset> findByOwnerPlayerIdAndAssetTypeOrderByCreatedAtDescIdDesc(
            UUID ownerPlayerId, AssetType assetType);

    /**
     * 내 자산 목록 첫 페이지. {@code ix_owned_assets_owner_type} 인덱스를 순서대로 읽고 멈춘다.
     * 한 장 더(limit = size + 1) 읽어 다음 페이지가 있는지 판단한다.
     */
    @Query(value = """
            SELECT * FROM owned_assets
             WHERE owner_player_id = :owner AND asset_type = :type AND lifecycle_status <> 'BURNED'
             ORDER BY created_at DESC, id DESC
             LIMIT :limit
            """, nativeQuery = true)
    List<OwnedAsset> findPage(@Param("owner") UUID owner, @Param("type") String type, @Param("limit") int limit);

    /**
     * 커서 다음 페이지. (created_at, id) 행 비교라 OFFSET 과 달리 뒤 페이지로 갈수록 느려지지 않고,
     * 그 사이에 새 자산이 생겨도 같은 항목이 두 번 나오거나 빠지지 않는다.
     */
    @Query(value = """
            SELECT * FROM owned_assets
             WHERE owner_player_id = :owner AND asset_type = :type AND lifecycle_status <> 'BURNED'
               AND (created_at, id) < (:createdAt, :id)
             ORDER BY created_at DESC, id DESC
             LIMIT :limit
            """, nativeQuery = true)
    List<OwnedAsset> findPageAfter(@Param("owner") UUID owner, @Param("type") String type,
            @Param("createdAt") Instant createdAt, @Param("id") UUID id, @Param("limit") int limit);

    /** 소유자까지 함께 조건에 넣어 타인 자산은 404 로 숨긴다. */
    Optional<OwnedAsset> findByIdAndOwnerPlayerId(UUID id, UUID ownerPlayerId);
}
