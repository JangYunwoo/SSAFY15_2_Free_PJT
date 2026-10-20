package com.ssafy.seoulisland.profile;

import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface PlayerProfileRepository extends JpaRepository<PlayerProfile, UUID> {
}
