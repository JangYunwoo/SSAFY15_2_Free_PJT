package com.ssafy.seoulisland.generation;

/**
 * 업로드 파일의 용도.
 *
 * <p>V6__mvp3_generation.sql · V26__vehicle_customization.sql 의 {@code ck_uploaded_file_purpose} CHECK 값과 1:1 로 맞춘다.
 */
public enum FilePurpose {

    /** 사용자가 올린 생성 입력 원본 이미지 */
    GENERATION_SOURCE,

    /** worker 가 만들어 올린 생성 결과(GLB) */
    GENERATION_RESULT,

    /** 미리보기 썸네일 */
    THUMBNAIL,

    /** 사용자 decal 원본을 서버가 다시 인코딩한 불변 derivative (V26). preset 이 참조하는 동안 영구 */
    CUSTOMIZATION_DECAL,

    /** 클라이언트가 합성한 1024x512 PNG cache (V26). 언제든 다시 만들 수 있다 */
    CUSTOMIZATION_PREVIEW
}
