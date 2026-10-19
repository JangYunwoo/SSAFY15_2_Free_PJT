package com.ssafy.seoulisland.generation;

/**
 * 생성 결과물의 검증 상태.
 *
 * <p>{@code ck_generation_artifact_status} CHECK 값과 1:1 로 맞춘다.
 * PASSED 인 결과물만 저장(결제)할 수 있다.
 */
public enum ValidationStatus {

    /** 아직 검증 전 */
    PENDING,

    /** 폴리곤 수 · 파일 크기 · 실측 치수가 모두 기록되고 기준을 통과했다. */
    PASSED,

    /** 검증 실패. 저장할 수 없다. */
    FAILED
}
