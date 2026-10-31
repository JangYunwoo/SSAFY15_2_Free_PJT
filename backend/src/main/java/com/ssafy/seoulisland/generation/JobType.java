package com.ssafy.seoulisland.generation;

/**
 * 생성 작업의 종류.
 *
 * <p>{@code ck_generation_job_type} CHECK 값과 1:1 로 맞춘다. 종류마다 다른 규격은 {@link GenerationProfile} 데이터에 있다.
 */
public enum JobType {

    /** 이미지 -> 자동차 (MVP 3 범위) */
    IMAGE_TO_VEHICLE,

    /** 이미지 -> 가구 */
    IMAGE_TO_FURNITURE,

    /** 이미지 -> 치장 아이템 */
    IMAGE_TO_COSMETIC,

    /** 2D 기준 그림 -> 물고기 (운영자 전용 미리 만들기, 7번 도감) */
    IMAGE_TO_FISH;

    /** 이 종류의 기본 프로필 코드 (generation_profiles.code). */
    public String defaultProfileCode() {
        return switch (this) {
            case IMAGE_TO_VEHICLE -> GenerationProfile.VEHICLE;
            case IMAGE_TO_FURNITURE -> "FURNITURE";
            case IMAGE_TO_COSMETIC -> "COSMETIC";
            case IMAGE_TO_FISH -> GenerationProfile.FISH;
        };
    }
}
