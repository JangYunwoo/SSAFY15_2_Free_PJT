package com.ssafy.seoulisland.world;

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
 * 콘텐츠 버전. 월드·템플릿 등 운영 데이터 묶음의 배포 단위다.
 *
 * <p>테이블 {@code content_versions} (V1__foundation.sql).
 */
@Entity
@Table(name = "content_versions")
public class ContentVersion {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    @Column(name = "version", nullable = false, length = 40, unique = true)
    private String version;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private ContentVersionStatus status;

    @Column(name = "published_at")
    private Instant publishedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected ContentVersion() {
    }

    public ContentVersion(String version) {
        this.version = version;
        this.status = ContentVersionStatus.DRAFT;
        this.createdAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    /** DRAFT 상태에서만 배포할 수 있다. */
    public void publish(Instant at) {
        if (status != ContentVersionStatus.DRAFT) {
            throw new IllegalStateException("배포할 수 없는 상태입니다: " + status);
        }
        this.status = ContentVersionStatus.PUBLISHED;
        this.publishedAt = at;
    }

    public void retire() {
        this.status = ContentVersionStatus.RETIRED;
    }

    public UUID getId() {
        return id;
    }

    public String getVersion() {
        return version;
    }

    public ContentVersionStatus getStatus() {
        return status;
    }

    public Instant getPublishedAt() {
        return publishedAt;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
