package com.ssafy.seoulisland.generation;

/**
 * 생성 작업의 종류.
 *
 * <p>{@code ck_generation_job_type} CHECK 값과 1:1 로 맞춘다. MVP 3 는 IMAGE_TO_VEHICLE 만 쓴다.
 */
public enum JobType {

    /** 이미지 -> 자동차 (MVP 3 범위) */
    IMAGE_TO_VEHICLE,

    /** 이미지 -> 가구 */
    IMAGE_TO_FURNITURE,

    /** 이미지 -> 치장 아이템 */
    IMAGE_TO_COSMETIC
}
