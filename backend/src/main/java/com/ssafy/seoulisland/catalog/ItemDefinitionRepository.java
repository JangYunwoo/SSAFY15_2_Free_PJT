package com.ssafy.seoulisland.catalog;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ItemDefinitionRepository extends JpaRepository<ItemDefinition, UUID> {

    Optional<ItemDefinition> findByCode(String code);
}
