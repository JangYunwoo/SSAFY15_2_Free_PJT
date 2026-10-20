package com.ssafy.seoulisland.generation;

import java.time.Instant;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import com.ssafy.seoulisland.catalog.ItemDefinition;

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
 * 차량 기능 템플릿. 바퀴 · 좌석 · 충돌 · 속도 · 가속 · 조향의 정본이다.
 *
 * <p>생성된 GLB 는 외형만 담당하고 성능을 바꾸지 않는다 (docs/mvp.md:386, 471).
 * 저장 가격은 {@link #templateItem} 의 base_price 에서 읽는다.
 *
 * <p>(code, version) 이 유일하다. 현행본은 같은 code 중 ACTIVE 이면서 version 이 가장 큰 행이다.
 */
@Entity
@Table(name = "vehicle_templates")
public class VehicleTemplate {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    /** 저장 가격의 출처가 되는 아이템 정의 */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "template_item_id", nullable = false)
    private ItemDefinition templateItem;

    @Column(name = "code", nullable = false, length = 60)
    private String code;

    /** 1부터 올라가는 템플릿 버전. 자산에 고정 참조된다. */
    @Column(name = "version", nullable = false)
    private int version;

    /** 물리 설정 (질량 · 마찰 · 서스펜션 등) */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "physics_config_json", columnDefinition = "jsonb", nullable = false)
    private String physicsConfigJson;

    /** 부착점 설정 (바퀴 · 좌석 위치 등) */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "attachment_config_json", columnDefinition = "jsonb", nullable = false)
    private String attachmentConfigJson;

    /** 한계 설정 (최고 속도 · 가속 · 조향각 등) */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "limit_config_json", columnDefinition = "jsonb", nullable = false)
    private String limitConfigJson;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private DefinitionStatus status;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected VehicleTemplate() {
    }

    public VehicleTemplate(ItemDefinition templateItem, String code, int version,
            String physicsConfigJson, String attachmentConfigJson, String limitConfigJson,
            DefinitionStatus status) {
        if (templateItem == null) {
            throw new IllegalArgumentException("templateItem 은 필수다");
        }
        if (code == null || code.isBlank()) {
            throw new IllegalArgumentException("code 는 필수다");
        }
        if (version <= 0) {
            throw new IllegalArgumentException("version 은 1 이상이어야 한다: " + version);
        }
        this.templateItem = templateItem;
        this.code = code;
        this.version = version;
        this.physicsConfigJson = emptyObjectIfBlank(physicsConfigJson);
        this.attachmentConfigJson = emptyObjectIfBlank(attachmentConfigJson);
        this.limitConfigJson = emptyObjectIfBlank(limitConfigJson);
        this.status = status == null ? DefinitionStatus.DRAFT : status;
        this.createdAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    /** 현행본으로 승격 */
    public void activate() {
        this.status = DefinitionStatus.ACTIVE;
    }

    /** 퇴역. 이미 고정 참조한 자산은 계속 이 버전을 쓴다. */
    public void retire() {
        this.status = DefinitionStatus.RETIRED;
    }

    public boolean isActive() {
        return status == DefinitionStatus.ACTIVE;
    }

    static String emptyObjectIfBlank(String json) {
        return json == null || json.isBlank() ? "{}" : json;
    }

    public UUID getId() { return id; }
    public ItemDefinition getTemplateItem() { return templateItem; }
    public String getCode() { return code; }
    public int getVersion() { return version; }
    public String getPhysicsConfigJson() { return physicsConfigJson; }
    public String getAttachmentConfigJson() { return attachmentConfigJson; }
    public String getLimitConfigJson() { return limitConfigJson; }
    public DefinitionStatus getStatus() { return status; }
    public Instant getCreatedAt() { return createdAt; }
}
