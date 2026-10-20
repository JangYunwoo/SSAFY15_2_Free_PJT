package com.ssafy.seoulisland.property;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

public interface PlayerPropertyRepository extends JpaRepository<PlayerProperty, Long> {
    List<PlayerProperty> findByPlayerId(Long playerId);
    Optional<PlayerProperty> findByPlayerIdAndPropertyId(Long playerId, String propertyId);
}
