package com.ssafy.seoulisland.asset;

import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface AssetTransferRepository extends JpaRepository<AssetTransfer, UUID> {
}
