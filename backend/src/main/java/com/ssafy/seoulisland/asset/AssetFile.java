package com.ssafy.seoulisland.asset;

import java.time.Instant;
import java.util.UUID;

import com.ssafy.seoulisland.generation.UploadedFile;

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
 * 자산에 연결된 파일 (모델 본체·미리보기). 역할당 1건이다.
 *
 * <p>테이블 {@code asset_files} (V2__mvp3_generation.sql).
 */
@Entity
@Table(name = "asset_files")
public class AssetFile {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "asset_id", nullable = false)
    private OwnedAsset asset;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "uploaded_file_id", nullable = false)
    private UploadedFile uploadedFile;

    @Enumerated(EnumType.STRING)
    @Column(name = "file_role", nullable = false, length = 20)
    private AssetFileRole fileRole;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected AssetFile() {
    }

    public AssetFile(OwnedAsset asset, UploadedFile uploadedFile, AssetFileRole fileRole) {
        this.asset = asset;
        this.uploadedFile = uploadedFile;
        this.fileRole = fileRole;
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

    public OwnedAsset getAsset() {
        return asset;
    }

    public UploadedFile getUploadedFile() {
        return uploadedFile;
    }

    public AssetFileRole getFileRole() {
        return fileRole;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
