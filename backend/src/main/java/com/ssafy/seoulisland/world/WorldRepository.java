package com.ssafy.seoulisland.world;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface WorldRepository extends JpaRepository<World, UUID> {

    Optional<World> findByCode(String code);
}
