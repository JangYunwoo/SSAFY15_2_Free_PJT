package com.ssafy.seoulisland.economy;

import java.time.Instant;
import java.util.UUID;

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
 * 코인 원장 한 줄. 수입은 양수, 지출은 음수다.
 *
 * <p>과거 원장은 고치지 않고 반대 방향 거래를 새로 추가한다.
 *
 * <p>테이블 {@code coin_transactions} (V1__foundation.sql).
 */
@Entity
@Table(name = "coin_transactions")
public class CoinTransaction {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "player_id", nullable = false)
    private GamePlayer player;

    /** 0 이 아닌 변동액. 수입 양수, 지출 음수. */
    @Column(name = "amount", nullable = false)
    private long amount;

    /** 이 원장을 반영한 직후의 잔액. */
    @Column(name = "balance_after", nullable = false)
    private long balanceAfter;

    @Enumerated(EnumType.STRING)
    @Column(name = "reason_type", nullable = false, length = 40)
    private CoinReasonType reasonType;

    /** 사유가 가리키는 대상 식별자 (자산 id, 작업 id 등). */
    @Column(name = "reason_id")
    private UUID reasonId;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "business_operation_id")
    private BusinessOperation businessOperation;

    @Enumerated(EnumType.STRING)
    @Column(name = "leg_type", nullable = false, length = 30)
    private CoinLegType legType;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected CoinTransaction() {
    }

    public CoinTransaction(GamePlayer player, long amount, long balanceAfter, CoinReasonType reasonType,
            UUID reasonId, BusinessOperation businessOperation, CoinLegType legType) {
        if (amount == 0) {
            throw new IllegalArgumentException("코인 원장 금액은 0일 수 없습니다.");
        }
        this.player = player;
        this.amount = amount;
        this.balanceAfter = balanceAfter;
        this.reasonType = reasonType;
        this.reasonId = reasonId;
        this.businessOperation = businessOperation;
        this.legType = legType;
        this.createdAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    public UUID getId() {
        return id;
    }

    public GamePlayer getPlayer() {
        return player;
    }

    public long getAmount() {
        return amount;
    }

    public long getBalanceAfter() {
        return balanceAfter;
    }

    public CoinReasonType getReasonType() {
        return reasonType;
    }

    public UUID getReasonId() {
        return reasonId;
    }

    public BusinessOperation getBusinessOperation() {
        return businessOperation;
    }

    public CoinLegType getLegType() {
        return legType;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
