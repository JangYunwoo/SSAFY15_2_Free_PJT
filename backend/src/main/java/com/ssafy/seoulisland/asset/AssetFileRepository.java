package com.ssafy.seoulisland.asset;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AssetFileRepository extends JpaRepository<AssetFile, UUID> {

    List<AssetFile> findByAssetId(UUID assetId);

    /** 목록 한 페이지의 파일을 한 번에 (자산마다 따로 묻지 않는다 — N+1). 서명할 저장 키까지 함께 읽는다. */
    @Query("select f from AssetFile f join fetch f.uploadedFile where f.asset.id in :assetIds")
    List<AssetFile> findWithFilesByAssetIds(@Param("assetIds") Collection<UUID> assetIds);

    /** {@code uq_asset_file_role} 로 역할당 최대 1건이다. */
    Optional<AssetFile> findByAssetIdAndFileRole(UUID assetId, AssetFileRole fileRole);
}
