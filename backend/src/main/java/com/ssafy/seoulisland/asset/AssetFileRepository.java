package com.ssafy.seoulisland.asset;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface AssetFileRepository extends JpaRepository<AssetFile, UUID> {

    List<AssetFile> findByAssetId(UUID assetId);

    /** {@code uq_asset_file_role} 로 역할당 최대 1건이다. */
    Optional<AssetFile> findByAssetIdAndFileRole(UUID assetId, AssetFileRole fileRole);
}
