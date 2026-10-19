package com.ssafy.seoulisland.economy;

import java.time.Instant;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import com.ssafy.seoulisland.identity.GamePlayer;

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
 * 멱등성 보장용 업무 작업 기록.
 *
 * <p>같은 키 + 같은 본문 해시면 저장해 둔 응답을 그대로 돌려주고, 같은 키 + 다른 본문이면 409 로 막는다.
 *
 * <p>테이블 {@code business_operations} (V1__foundation.sql).
 */
@Entity
@Table(name = "business_operations")
public class BusinessOperation {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "actor_player_id", nullable = false)
    private GamePlayer actorPlayer;

    @Column(name = "operation_type", nullable = false, length = 40)
    private String operationType;

    @Column(name = "idempotency_key", nullable = false, length = 100)
    private String idempotencyKey;

    /** 요청 본문의 소문자 16진 SHA-256 (64자 고정). */
    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "request_hash", nullable = false, length = 64)
    private String requestHash;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private OperationStatus status;

    @Column(name = "response_status")
    private Integer responseStatus;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "response_body_json", columnDefinition = "jsonb")
    private String responseBodyJson;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "completed_at")
    private Instant completedAt;

    protected BusinessOperation() {
    }

    public BusinessOperation(GamePlayer actorPlayer, String operationType, String idempotencyKey,
            String requestHash) {
        this.actorPlayer = actorPlayer;
        this.operationType = operationType;
        this.idempotencyKey = idempotencyKey;
        this.requestHash = requestHash;
        this.status = OperationStatus.STARTED;
        this.createdAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    /** 성공 응답을 저장해 재요청 때 그대로 재사용할 수 있게 한다. */
    public void commit(int httpStatus, String bodyJson, Instant at) {
        this.status = OperationStatus.COMMITTED;
        this.responseStatus = httpStatus;
        this.responseBodyJson = bodyJson;
        this.completedAt = at;
    }

    public void fail(Instant at) {
        this.status = OperationStatus.FAILED;
        this.completedAt = at;
    }

    /** 저장된 응답을 재사용할 수 있는 상태인지. */
    public boolean isCommitted() {
        return status == OperationStatus.COMMITTED;
    }

    /** 같은 멱등성 키로 들어온 요청이 같은 본문인지. */
    public boolean matchesRequestHash(String requestHash) {
        return this.requestHash.equals(requestHash);
    }

    public UUID getId() {
        return id;
    }

    public GamePlayer getActorPlayer() {
        return actorPlayer;
    }

    public String getOperationType() {
        return operationType;
    }

    public String getIdempotencyKey() {
        return idempotencyKey;
    }

    public String getRequestHash() {
        return requestHash;
    }

    public OperationStatus getStatus() {
        return status;
    }

    public Integer getResponseStatus() {
        return responseStatus;
    }

    public String getResponseBodyJson() {
        return responseBodyJson;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getCompletedAt() {
        return completedAt;
    }
}
