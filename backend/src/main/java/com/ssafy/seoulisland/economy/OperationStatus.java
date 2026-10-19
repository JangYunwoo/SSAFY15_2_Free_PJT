package com.ssafy.seoulisland.economy;

/** 업무 작업 상태. V1 {@code ck_business_operation_status} 와 값이 같아야 한다. */
public enum OperationStatus {
    /** 시작 기록만 남은 상태. */
    STARTED,
    /** 성공 응답까지 저장한 상태 (같은 키 재요청 시 그대로 재사용한다). */
    COMMITTED,
    FAILED
}
