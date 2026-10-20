package com.ssafy.seoulisland.market;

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
 * 창작 장터에 올린 작품 하나.
 *
 * <p>테이블 {@code market_listings} (V10__server_side_save.sql).
 *
 * <p>그림은 둘 중 하나로 온다. 사용자가 그린 작품은 {@code art}(PNG data URL),
 * 시스템 진열품은 {@code seedKey}(클라이언트에 내장된 그림 이름)다.
 * {@code creatorPlayerId} 가 null 이면 시스템 진열품이라 판매 수익을 받을 사람이 없다.
 *
 * <p>작성자·구매자는 연관관계 대신 id 로만 들고 있다. 목록 조회에서 지연 로딩을 건드리지
 * 않으려는 것이다 (ERROR_LOG ERR-20261019-013).
 */
@Entity
@Table(name = "market_listings")
public class MarketListing {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    @Enumerated(EnumType.STRING)
    @Column(name = "kind", nullable = false, length = 20)
    private MarketKind kind;

    @Column(name = "name", nullable = false, length = 40)
    private String name;

    @Column(name = "price", nullable = false)
    private long price;

    /** {@code data:image/png;base64,...} 수백 KB 까지 들어온다. */
    @Column(name = "art", columnDefinition = "text")
    private String art;

    @Column(name = "base_color", length = 20)
    private String baseColor;

    @Column(name = "model_url", length = 512)
    private String modelUrl;

    @Column(name = "seed_key", length = 40, unique = true)
    private String seedKey;

    @Column(name = "creator_player_id")
    private UUID creatorPlayerId;

    /** 올릴 때의 닉네임. 진열품은 가상 작가 이름이다. */
    @Column(name = "creator_name", nullable = false, length = 20)
    private String creatorName;

    @Column(name = "active", nullable = false)
    private boolean active;

    @Enumerated(EnumType.STRING)
    @Column(name = "review_status", nullable = false, length = 20)
    private ReviewStatus reviewStatus;

    @Column(name = "review_note", length = 200)
    private String reviewNote;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "reviewed_at")
    private Instant reviewedAt;

    protected MarketListing() {
    }

    /** 사용자가 새로 올린 작품. 심사 대기로 시작한다. */
    public MarketListing(MarketKind kind, String name, long price, String art, String baseColor,
            String modelUrl, UUID creatorPlayerId, String creatorName) {
        this.kind = kind;
        this.name = name;
        this.price = price;
        this.art = art;
        this.baseColor = baseColor;
        this.modelUrl = modelUrl;
        this.creatorPlayerId = creatorPlayerId;
        this.creatorName = creatorName;
        this.active = true;
        this.reviewStatus = ReviewStatus.PENDING;
        this.createdAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    /** 지금 다른 사람이 살 수 있는지. 판매 중이고 심사를 통과해야 한다. */
    public boolean isOnSale() {
        return active && reviewStatus == ReviewStatus.APPROVED;
    }

    public boolean isCreatedBy(UUID playerId) {
        return creatorPlayerId != null && creatorPlayerId.equals(playerId);
    }

    public void approve(Instant at) {
        this.reviewStatus = ReviewStatus.APPROVED;
        this.reviewedAt = at;
    }

    /** 판매 중지. 이미 산 사람의 소유는 그대로다. */
    public void stop() {
        this.active = false;
    }

    public UUID getId() {
        return id;
    }

    public MarketKind getKind() {
        return kind;
    }

    public String getName() {
        return name;
    }

    public long getPrice() {
        return price;
    }

    public String getArt() {
        return art;
    }

    public String getBaseColor() {
        return baseColor;
    }

    public String getModelUrl() {
        return modelUrl;
    }

    public String getSeedKey() {
        return seedKey;
    }

    public UUID getCreatorPlayerId() {
        return creatorPlayerId;
    }

    public String getCreatorName() {
        return creatorName;
    }

    public boolean isActive() {
        return active;
    }

    public ReviewStatus getReviewStatus() {
        return reviewStatus;
    }

    public String getReviewNote() {
        return reviewNote;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getReviewedAt() {
        return reviewedAt;
    }
}
