package com.ssafy.seoulisland.shop;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

public interface PlayerItemRepository extends JpaRepository<PlayerItem, Long> {

    Optional<PlayerItem> findByPlayerIdAndItemId(Long playerId, String itemId);

    List<PlayerItem> findByPlayerId(Long playerId);
}
