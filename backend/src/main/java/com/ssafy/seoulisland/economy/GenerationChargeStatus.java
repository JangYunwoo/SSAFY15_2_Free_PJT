package com.ssafy.seoulisland.economy;

/** 생성 비용 정산 상태. V19 {@code ck_generation_charge_status} 와 값이 같아야 한다. */
public enum GenerationChargeStatus {
    /** 접수 때 잔액에서 빠졌고 작업이 아직 끝나지 않았다. */
    HELD,
    /** 작업이 SUCCEEDED 로 끝나 비용이 확정됐다. 코인은 더 움직이지 않는다. */
    CAPTURED,
    /** 작업이 FAILED · TIMEOUT · CANCELLED 로 끝나 같은 금액을 돌려줬다. */
    REFUNDED
}
