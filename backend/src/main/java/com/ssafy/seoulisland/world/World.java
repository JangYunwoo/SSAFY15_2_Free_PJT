package com.ssafy.seoulisland.world;

import java.time.Instant;
import java.util.UUID;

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
 * 월드(섬). 플레이어의 자동차 선택은 월드별로 1대씩 유지된다.
 *
 * <p>테이블 {@code worlds} (V1__foundation.sql).
 */
@Entity
@Table(name = "worlds")
public class World {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "content_version_id", nullable = false)
    private ContentVersion contentVersion;

    @Column(name = "code", nullable = false, length = 40)
    private String code;

    @Column(name = "name", nullable = false, length = 80)
    private String name;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private WorldStatus status;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected World() {
    }

    public World(ContentVersion contentVersion, String code, String name) {
        this.contentVersion = contentVersion;
        this.code = code;
        this.name = name;
        this.status = WorldStatus.ACTIVE;
        this.createdAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    public boolean isActive() {
        return status == WorldStatus.ACTIVE;
    }

    public void changeStatus(WorldStatus status) {
        this.status = status;
    }

    public UUID getId() {
        return id;
    }

    public ContentVersion getContentVersion() {
        return contentVersion;
    }

    public String getCode() {
        return code;
    }

    public String getName() {
        return name;
    }

    public WorldStatus getStatus() {
        return status;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
