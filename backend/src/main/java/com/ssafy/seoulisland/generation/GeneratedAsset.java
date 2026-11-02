package com.ssafy.seoulisland.generation;

import java.time.Instant;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import com.ssafy.seoulisland.asset.OwnedAsset;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

/**
 * 저장(결제) 후 영구 자산이 된 생성 결과.
 *
 * <p>PK 가 곧 {@code owned_assets.id} 이다. 같은 작업 결과는 한 번만 구매된다
 * ({@code uq_generated_asset_job}, {@code uq_generated_asset_artifact}).
 *
 * <p>PK 를 직접 넣는 방식이라 식별자가 이미 채워진 채로 저장된다. Spring Data 의
 * {@code save()} 는 이 경우 merge 경로를 타므로 반드시 반환된 인스턴스를 써야 한다.
 */
@Entity
@Table(name = "generated_assets")
public class GeneratedAsset {

    /** PK 이자 owned_assets FK */
    @Id
    @Column(name = "owned_asset_id", nullable = false, updatable = false)
    private UUID ownedAssetId;

    /** 읽기 전용 연관. 쓰기는 {@link #ownedAssetId} 로 한다. */
    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "owned_asset_id", insertable = false, updatable = false)
    private OwnedAsset ownedAsset;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "generation_job_id", nullable = false, unique = true)
    private GenerationJob generationJob;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "generation_artifact_id", nullable = false, unique = true)
    private GenerationArtifact generationArtifact;

    /** 생성 당시 모델 · 프롬프트 · 검증 요약 등을 담는 스냅샷 */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "generation_metadata_json", columnDefinition = "jsonb", nullable = false)
    private String generationMetadataJson;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    /** 관리자가 끈 시각 (8번 3단계). 있으면 게임은 GLB 대신 기본 모양. 쓰기는 관리자 서비스가 SQL 로 한다. */
    @Column(name = "disabled_at", insertable = false, updatable = false)
    private Instant disabledAt;

    protected GeneratedAsset() {
    }

    public GeneratedAsset(UUID ownedAssetId, GenerationJob generationJob,
            GenerationArtifact generationArtifact, String generationMetadataJson) {
        if (ownedAssetId == null) {
            throw new IllegalArgumentException("ownedAssetId 는 필수다");
        }
        if (generationJob == null) {
            throw new IllegalArgumentException("generationJob 은 필수다");
        }
        if (generationArtifact == null) {
            throw new IllegalArgumentException("generationArtifact 는 필수다");
        }
        this.ownedAssetId = ownedAssetId;
        this.generationJob = generationJob;
        this.generationArtifact = generationArtifact;
        this.generationMetadataJson = VehicleTemplate.emptyObjectIfBlank(generationMetadataJson);
        this.createdAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    public UUID getOwnedAssetId() { return ownedAssetId; }
    public OwnedAsset getOwnedAsset() { return ownedAsset; }
    public GenerationJob getGenerationJob() { return generationJob; }
    public GenerationArtifact getGenerationArtifact() { return generationArtifact; }
    public String getGenerationMetadataJson() { return generationMetadataJson; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getDisabledAt() { return disabledAt; }
    public boolean isDisabled() { return disabledAt != null; }
}
