package com.ssafy.seoulisland.world;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ContentVersionRepository extends JpaRepository<ContentVersion, UUID> {

    Optional<ContentVersion> findByVersion(String version);
}
