package com.ssafy.seoulisland.market;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

/**
 * 장터 구매 한 건.
 *
 * <p>테이블 {@code market_purchases} (V10__server_side_save.sql).
 * {@code (listing_id, buyer_player_id)} 유일 조건이 "한 작품은 한 번만 산다"를 DB 에서 지킨다.
 *
 * <p>{@code price = fee + net}. 산 시점의 금액을 박아 둬서 나중에 수수료율이 바뀌어도
 * 판매 내역이 달라지지 않는다.
 */
@Entity
@Table(name = "market_purchases")
public class MarketPurchase {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    @Column(name = "listing_id", nullable = false)
    private UUID listingId;

    @Column(name = "buyer_player_id", nullable = false)
    private UUID buyerPlayerId;

    @Column(name = "price", nullable = false)
    private long price;

    /** 장터 수수료. 아무에게도 적립하지 않는다. */
    @Column(name = "fee", nullable = false)
    private long fee;

    /** 작가가 받는 몫. */
    @Column(name = "net", nullable = false)
    private long net;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected MarketPurchase() {
    }

    public MarketPurchase(UUID listingId, UUID buyerPlayerId, long price, long fee, long net) {
        this.listingId = listingId;
        this.buyerPlayerId = buyerPlayerId;
        this.price = price;
        this.fee = fee;
        this.net = net;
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

    public UUID getListingId() {
        return listingId;
    }

    public UUID getBuyerPlayerId() {
        return buyerPlayerId;
    }

    public long getPrice() {
        return price;
    }

    public long getFee() {
        return fee;
    }

    public long getNet() {
        return net;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
