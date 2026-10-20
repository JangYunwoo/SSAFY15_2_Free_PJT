package com.ssafy.seoulisland.asset;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface OwnedAssetRepository extends JpaRepository<OwnedAsset, UUID> {

    /** 내 자산 목록. {@code ix_owned_assets_owner_type} 인덱스 순서와 같다. */
    List<OwnedAsset> findByOwnerPlayerIdAndAssetTypeOrderByCreatedAtDescIdDesc(
            UUID ownerPlayerId, AssetType assetType);

    /** 소유자까지 함께 조건에 넣어 타인 자산은 404 로 숨긴다. */
    Optional<OwnedAsset> findByIdAndOwnerPlayerId(UUID id, UUID ownerPlayerId);
}
