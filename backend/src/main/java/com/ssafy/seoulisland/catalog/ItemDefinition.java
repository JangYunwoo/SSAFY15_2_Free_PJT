package com.ssafy.seoulisland.catalog;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

/**
 * 아이템 정의. 가격의 원본이며, 클라이언트가 보낸 가격은 믿지 않는다.
 *
 * <p>테이블 {@code item_definitions} (V1__foundation.sql).
 */
@Entity
@Table(name = "item_definitions")
public class ItemDefinition {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    /** 코드형 식별자 (예: {@code VEHICLE_TEMPLATE_SEDAN}). */
    @Column(name = "code", nullable = false, length = 60, unique = true)
    private String code;

    @Column(name = "name", nullable = false, length = 80)
    private String name;

    @Enumerated(EnumType.STRING)
    @Column(name = "item_type", nullable = false, length = 30)
    private ItemType itemType;

    @Column(name = "base_price", nullable = false)
    private long basePrice;

    @Column(name = "stackable", nullable = false)
    private boolean stackable;

    @Column(name = "tradable", nullable = false)
    private boolean tradable;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected ItemDefinition() {
    }

    public ItemDefinition(String code, String name, ItemType itemType, long basePrice,
            boolean stackable, boolean tradable) {
        this.code = code;
        this.name = name;
        this.itemType = itemType;
        this.basePrice = basePrice;
        this.stackable = stackable;
        this.tradable = tradable;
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

    public String getCode() {
        return code;
    }

    public String getName() {
        return name;
    }

    public ItemType getItemType() {
        return itemType;
    }

    public long getBasePrice() {
        return basePrice;
    }

    public boolean isStackable() {
        return stackable;
    }

    public boolean isTradable() {
        return tradable;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
