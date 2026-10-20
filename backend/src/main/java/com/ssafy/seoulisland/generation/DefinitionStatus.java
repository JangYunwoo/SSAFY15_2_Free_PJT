package com.ssafy.seoulisland.generation;

/**
 * 차량 템플릿 · 스타일 프로필 같은 "정의" 테이블의 공통 수명 상태.
 *
 * <p>{@code ck_vehicle_template_status} · {@code ck_style_profile_status} CHECK 값과 1:1 로 맞춘다.
 */
public enum DefinitionStatus {

    /** 작성 중. 생성 작업에 쓰지 않는다. */
    DRAFT,

    /** 사용 가능. 같은 code 중 version 이 가장 큰 ACTIVE 가 현행본이다. */
    ACTIVE,

    /** 퇴역. 이미 고정된 기존 자산은 계속 이 버전을 참조한다. */
    RETIRED
}
