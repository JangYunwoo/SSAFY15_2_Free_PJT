package com.ssafy.seoulisland.generation;

/**
 * 생성 입력 이미지의 촬영 방향.
 *
 * <p>FRONT 는 필수, 나머지는 선택이다 (V2__mvp3_generation.sql:154).
 * 한 작업 안에서 같은 방향을 두 번 넣을 수 없다 ({@code uq_generation_job_input_view}).
 */
public enum ViewRole {

    /** 정면 (필수) */
    FRONT,

    /** 후면 */
    BACK,

    /** 좌측면 */
    LEFT,

    /** 우측면 */
    RIGHT
}
