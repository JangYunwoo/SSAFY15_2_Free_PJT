package com.ssafy.seoulisland.generation;

/**
 * 업로드 파일의 검사 상태.
 *
 * <p>V2__mvp3_generation.sql 의 {@code ck_uploaded_file_scan_status} CHECK 값과 1:1 로 맞춘다.
 */
public enum ScanStatus {

    /** 아직 검사 전 (presigned PUT 만 내준 상태) */
    PENDING,

    /** 검사 통과. mime_type · size_bytes · checksum 이 모두 채워져 있어야 한다. */
    CLEAN,

    /** 검사 거부. reject_reason 에 사유를 남긴다. */
    REJECTED
}
