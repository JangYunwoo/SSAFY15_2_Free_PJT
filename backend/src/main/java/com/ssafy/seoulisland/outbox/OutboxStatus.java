package com.ssafy.seoulisland.outbox;

/** Outbox 발행 상태. V1 {@code ck_outbox_event_status} 와 값이 같아야 한다. */
public enum OutboxStatus {
    /** 발행 대기. */
    PENDING,
    /** 워커가 집어간 상태. */
    PROCESSING,
    SENT,
    FAILED
}
