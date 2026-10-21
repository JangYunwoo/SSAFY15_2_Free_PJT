package com.ssafy.seoulisland.asset;

import java.time.Instant;
import java.util.UUID;

import com.ssafy.seoulisland.economy.BusinessOperation;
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
 * 자산 소유권 이전 이력. 수정·삭제 없이 쌓기만 한다.
 *
 * <p>테이블 {@code asset_transfers} (V1__foundation.sql).
 */
@Entity
@Table(name = "asset_transfers")
public class AssetTransfer {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "asset_id", nullable = false)
    private OwnedAsset asset;

    /** 최초 생성({@link TransferType#CREATE})이면 비어 있다. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "from_player_id")
    private GamePlayer fromPlayer;

    /** 시스템 매입({@link TransferType#SALE})이면 비어 있다 (V26). */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "to_player_id")
    private GamePlayer toPlayer;

    @Enumerated(EnumType.STRING)
    @Column(name = "transfer_type", nullable = false, length = 20)
    private TransferType transferType;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "business_operation_id")
    private BusinessOperation businessOperation;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected AssetTransfer() {
    }

    public AssetTransfer(OwnedAsset asset, GamePlayer fromPlayer, GamePlayer toPlayer,
            TransferType transferType, BusinessOperation businessOperation) {
        if (transferType == TransferType.CREATE && fromPlayer != null) {
            throw new IllegalArgumentException("최초 생성 이력에는 이전 소유자를 둘 수 없습니다.");
        }
        if ((transferType == TransferType.SALE) != (toPlayer == null)) {
            throw new IllegalArgumentException("시스템 매입(SALE) 이력만 받는 사람이 비어 있습니다.");
        }
        this.asset = asset;
        this.fromPlayer = fromPlayer;
        this.toPlayer = toPlayer;
        this.transferType = transferType;
        this.businessOperation = businessOperation;
        this.createdAt = Instant.now();
    }

    /** 최초 생성 이력. */
    public static AssetTransfer created(OwnedAsset asset, GamePlayer owner, BusinessOperation operation) {
        return new AssetTransfer(asset, null, owner, TransferType.CREATE, operation);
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

    public OwnedAsset getAsset() {
        return asset;
    }

    public GamePlayer getFromPlayer() {
        return fromPlayer;
    }

    public GamePlayer getToPlayer() {
        return toPlayer;
    }

    public TransferType getTransferType() {
        return transferType;
    }

    public BusinessOperation getBusinessOperation() {
        return businessOperation;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
