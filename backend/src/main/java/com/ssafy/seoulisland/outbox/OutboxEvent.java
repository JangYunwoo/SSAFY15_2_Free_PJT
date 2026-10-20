package com.ssafy.seoulisland.outbox;

import java.time.Instant;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import com.ssafy.seoulisland.economy.BusinessOperation;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

/**
 * Transactional outbox 이벤트. 업무 트랜잭션과 같은 커밋에 기록하고 나중에 따로 발행한다.
 *
 * <p>테이블 {@code outbox_events} (V1__foundation.sql).
 */
@Entity
@Table(name = "outbox_events")
public class OutboxEvent {

    /** 본문이 없을 때 넣는 기본값. DB 기본값과 같다. */
    private static final String EMPTY_PAYLOAD = "{}";

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    /** 이 이벤트를 만든 업무 작업. 시스템 발행 이벤트는 비어 있다. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "business_operation_id")
    private BusinessOperation businessOperation;

    @Column(name = "event_type", nullable = false, length = 60)
    private String eventType;

    @Column(name = "aggregate_type", nullable = false, length = 40)
    private String aggregateType;

    @Column(name = "aggregate_id", nullable = false)
    private UUID aggregateId;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "payload_json", nullable = false, columnDefinition = "jsonb")
    private String payloadJson;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private OutboxStatus status;

    /** 시스템 재시도 횟수. */
    @Column(name = "attempt_count", nullable = false)
    private int attemptCount;

    /** 이 시각 이후에 집어간다 (재시도 backoff). */
    @Column(name = "available_at", nullable = false)
    private Instant availableAt;

    @Column(name = "processed_at")
    private Instant processedAt;

    @Column(name = "last_error", length = 500)
    private String lastError;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected OutboxEvent() {
    }

    public OutboxEvent(BusinessOperation businessOperation, String eventType, String aggregateType,
            UUID aggregateId, String payloadJson) {
        this.businessOperation = businessOperation;
        this.eventType = eventType;
        this.aggregateType = aggregateType;
        this.aggregateId = aggregateId;
        this.payloadJson = payloadJson == null ? EMPTY_PAYLOAD : payloadJson;
        this.status = OutboxStatus.PENDING;
        this.attemptCount = 0;
        Instant now = Instant.now();
        this.availableAt = now;
        this.createdAt = now;
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
        if (availableAt == null) {
            availableAt = createdAt;
        }
    }

    /** 워커가 집어갔다. */
    public void markProcessing() {
        this.status = OutboxStatus.PROCESSING;
        this.attemptCount++;
    }

    public void markSent(Instant at) {
        this.status = OutboxStatus.SENT;
        this.processedAt = at;
        this.lastError = null;
    }

    /** 발행 실패. {@code retryAt} 이 있으면 그 시각 이후 다시 집어간다. */
    public void markFailed(String errorMessage, Instant retryAt) {
        this.lastError = errorMessage;
        if (retryAt == null) {
            this.status = OutboxStatus.FAILED;
        } else {
            this.status = OutboxStatus.PENDING;
            this.availableAt = retryAt;
        }
    }

    public UUID getId() {
        return id;
    }

    public BusinessOperation getBusinessOperation() {
        return businessOperation;
    }

    public String getEventType() {
        return eventType;
    }

    public String getAggregateType() {
        return aggregateType;
    }

    public UUID getAggregateId() {
        return aggregateId;
    }

    public String getPayloadJson() {
        return payloadJson;
    }

    public OutboxStatus getStatus() {
        return status;
    }

    public int getAttemptCount() {
        return attemptCount;
    }

    public Instant getAvailableAt() {
        return availableAt;
    }

    public Instant getProcessedAt() {
        return processedAt;
    }

    public String getLastError() {
        return lastError;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
