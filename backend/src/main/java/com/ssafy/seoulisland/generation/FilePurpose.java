package com.ssafy.seoulisland.generation;

/**
 * 업로드 파일의 용도.
 *
 * <p>V2__mvp3_generation.sql 의 {@code ck_uploaded_file_purpose} CHECK 값과 1:1 로 맞춘다.
 */
public enum FilePurpose {

    /** 사용자가 올린 생성 입력 원본 이미지 */
    GENERATION_SOURCE,

    /** worker 가 만들어 올린 생성 결과(GLB) */
    GENERATION_RESULT,

    /** 미리보기 썸네일 */
    THUMBNAIL
}
