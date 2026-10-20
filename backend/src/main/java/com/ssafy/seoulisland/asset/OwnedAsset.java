package com.ssafy.seoulisland.asset;

import java.time.Instant;
import java.util.UUID;

import com.ssafy.seoulisland.catalog.ItemDefinition;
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
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * 개체로 구분되는 고유 자산(자동차·부동산 등). 수량이 아니라 1건씩 소유권을 추적한다.
 *
 * <p>생성 직후에는 {@link AssetLifecycleStatus#PENDING} 이고, 결과 파일까지 연결된 뒤
 * {@link #activate()} 로 ACTIVE 가 된다.
 *
 * <p>테이블 {@code owned_assets} (V1__foundation.sql).
 */
@Entity
@Table(name = "owned_assets")
public class OwnedAsset {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    @Enumerated(EnumType.STRING)
    @Column(name = "asset_type", nullable = false, length = 30)
    private AssetType assetType;

    /** 이 자산이 따르는 아이템 정의 (가격·기능 원본). 없을 수 있다. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "template_item_id")
    private ItemDefinition templateItem;

    /** 최초 제작자. 거래로 소유자가 바뀌어도 그대로 남아 창작자 수익의 근거가 된다. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "creator_player_id")
    private GamePlayer creatorPlayer;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "owner_player_id", nullable = false)
    private GamePlayer ownerPlayer;

    @Enumerated(EnumType.STRING)
    @Column(name = "lifecycle_status", nullable = false, length = 20)
    private AssetLifecycleStatus lifecycleStatus;

    @Column(name = "tradable", nullable = false)
    private boolean tradable;

    @Version
    @Column(name = "row_version", nullable = false)
    private long rowVersion;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected OwnedAsset() {
    }

    public OwnedAsset(AssetType assetType, ItemDefinition templateItem, GamePlayer creatorPlayer,
            GamePlayer ownerPlayer, boolean tradable) {
        this.assetType = assetType;
        this.templateItem = templateItem;
        this.creatorPlayer = creatorPlayer;
        this.ownerPlayer = ownerPlayer;
        this.lifecycleStatus = AssetLifecycleStatus.PENDING;
        this.tradable = tradable;
        Instant now = Instant.now();
        this.createdAt = now;
        this.updatedAt = now;
    }

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        if (createdAt == null) {
            createdAt = now;
        }
        updatedAt = now;
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = Instant.now();
    }

    /** 준비가 끝난 자산을 사용 가능 상태로 올린다. PENDING 에서만 가능하다. */
    public void activate() {
        if (lifecycleStatus != AssetLifecycleStatus.PENDING) {
            throw new IllegalStateException("활성화할 수 없는 상태입니다: " + lifecycleStatus);
        }
        this.lifecycleStatus = AssetLifecycleStatus.ACTIVE;
    }

    public void suspend() {
        this.lifecycleStatus = AssetLifecycleStatus.SUSPENDED;
    }

    public void burn() {
        this.lifecycleStatus = AssetLifecycleStatus.BURNED;
    }

    /** 소유권을 넘긴다. 이전 이력은 {@link AssetTransfer} 로 따로 남긴다. */
    public void transferTo(GamePlayer newOwner) {
        this.ownerPlayer = newOwner;
    }

    public boolean isOwnedBy(UUID playerId) {
        return ownerPlayer != null && ownerPlayer.getId() != null && ownerPlayer.getId().equals(playerId);
    }

    public boolean isActive() {
        return lifecycleStatus == AssetLifecycleStatus.ACTIVE;
    }

    public UUID getId() {
        return id;
    }

    public AssetType getAssetType() {
        return assetType;
    }

    public ItemDefinition getTemplateItem() {
        return templateItem;
    }

    public GamePlayer getCreatorPlayer() {
        return creatorPlayer;
    }

    public GamePlayer getOwnerPlayer() {
        return ownerPlayer;
    }

    public AssetLifecycleStatus getLifecycleStatus() {
        return lifecycleStatus;
    }

    public boolean isTradable() {
        return tradable;
    }

    public long getRowVersion() {
        return rowVersion;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
