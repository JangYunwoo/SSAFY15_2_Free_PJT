package com.ssafy.seoulisland.vehicle;

import java.time.Instant;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import com.ssafy.seoulisland.asset.OwnedAsset;
import com.ssafy.seoulisland.generation.VehicleTemplate;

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
 * 실제로 탈 수 있는 자동차 한 대. 생성된 외형과 버전이 고정된 기능 템플릿을 잇는다.
 *
 * <p>성능 수치는 전부 {@link VehicleTemplate} 에서 읽는다. appearance_config_json 은 외형만 담는다
 * (docs/mvp.md:386, 471).
 *
 * <p>PK 가 곧 {@code owned_assets.id} 이다.
 */
@Entity
@Table(name = "vehicle_instances")
public class VehicleInstance {

    /** PK 이자 owned_assets FK */
    @Id
    @Column(name = "owned_asset_id", nullable = false, updatable = false)
    private UUID ownedAssetId;

    /** 읽기 전용 연관. 쓰기는 {@link #ownedAssetId} 로 한다. */
    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "owned_asset_id", insertable = false, updatable = false)
    private OwnedAsset ownedAsset;

    /** 구매 시점에 고정한 기능 템플릿 버전 */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "vehicle_template_id", nullable = false)
    private VehicleTemplate vehicleTemplate;

    /** 외형 설정 (색 · 데칼 등). 성능에는 영향을 주지 않는다. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "appearance_config_json", columnDefinition = "jsonb", nullable = false)
    private String appearanceConfigJson;

    /** 외형 낙관적 동시성 리비전. 저장 API 가 compare-and-set 으로만 올린다 (V26). */
    @Column(name = "appearance_revision", nullable = false)
    private long appearanceRevision;

    /**
     * 이 차가 지원하는 외형 편집 {@code {schemaVersion:1, primaryPaint:'vertex-weight-v1'|'unsupported'}}.
     * 생성 결과 검사 보고서에서만 정한다 (클라이언트 값은 받지 않는다).
     */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "appearance_capability_json", columnDefinition = "jsonb", nullable = false)
    private String appearanceCapabilityJson;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    /**
     * 외형 종류: {@code GLB}(생성 차량) · {@code PROCEDURAL}(꾸밀 수 있는 기준 차량). 읽기 전용이다.
     * 새 행은 DB 기본값 GLB 를 받고, 기준 차량은 차량 꾸미기 서비스가 SQL 로 만든다 (V26).
     */
    @Column(name = "appearance_kind", nullable = false, insertable = false, updatable = false)
    private String appearanceKind;

    /** 장착 중인 preset. 쓰기는 차량 꾸미기 서비스가 한다 (읽기 전용). */
    @Column(name = "active_customization_id", insertable = false, updatable = false)
    private UUID activeCustomizationId;

    protected VehicleInstance() {
    }

    public VehicleInstance(UUID ownedAssetId, VehicleTemplate vehicleTemplate,
            String appearanceConfigJson) {
        this(ownedAssetId, vehicleTemplate, appearanceConfigJson, VehicleAppearance.UNSUPPORTED_CAPABILITY_JSON);
    }

    public VehicleInstance(UUID ownedAssetId, VehicleTemplate vehicleTemplate,
            String appearanceConfigJson, String appearanceCapabilityJson) {
        if (ownedAssetId == null) {
            throw new IllegalArgumentException("ownedAssetId 는 필수다");
        }
        if (vehicleTemplate == null) {
            throw new IllegalArgumentException("vehicleTemplate 은 필수다");
        }
        this.ownedAssetId = ownedAssetId;
        this.vehicleTemplate = vehicleTemplate;
        this.appearanceConfigJson = (appearanceConfigJson == null || appearanceConfigJson.isBlank())
                ? "{}" : appearanceConfigJson;
        this.appearanceCapabilityJson = (appearanceCapabilityJson == null || appearanceCapabilityJson.isBlank())
                ? VehicleAppearance.UNSUPPORTED_CAPABILITY_JSON : appearanceCapabilityJson;
        this.createdAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    /** 외형만 바꾼다. 성능 템플릿은 그대로 둔다. */
    public void changeAppearance(String appearanceConfigJson) {
        this.appearanceConfigJson = (appearanceConfigJson == null || appearanceConfigJson.isBlank())
                ? "{}" : appearanceConfigJson;
    }

    public UUID getOwnedAssetId() { return ownedAssetId; }
    public OwnedAsset getOwnedAsset() { return ownedAsset; }
    public VehicleTemplate getVehicleTemplate() { return vehicleTemplate; }
    public String getAppearanceConfigJson() { return appearanceConfigJson; }
    public long getAppearanceRevision() { return appearanceRevision; }
    public String getAppearanceCapabilityJson() { return appearanceCapabilityJson; }
    public Instant getCreatedAt() { return createdAt; }
    public String getAppearanceKind() { return appearanceKind == null ? "GLB" : appearanceKind; }
    public UUID getActiveCustomizationId() { return activeCustomizationId; }
    public boolean isProcedural() { return "PROCEDURAL".equals(appearanceKind); }
}
