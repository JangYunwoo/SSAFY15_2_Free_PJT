package com.ssafy.seoulisland.generation;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

/** 생성 프로필 저장소 */
public interface GenerationProfileRepository extends JpaRepository<GenerationProfile, String> {

    List<GenerationProfile> findAllByOrderByCode();
}
