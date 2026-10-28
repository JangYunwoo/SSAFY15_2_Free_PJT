package com.ssafy.seoulisland.generation;

import java.time.Instant;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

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
 * 생성물의 외형 통일 규칙 (셰이더 · 머티리얼 · 팔레트).
 *
 * <p>동글스울 전체가 같은 룩을 유지하도록 STYLING 단계에서 이 프로필을 적용한다.
 * (code, version) 이 유일하고, 현행본은 같은 code 중 ACTIVE 이면서 version 이 가장 큰 행이다.
 */
@Entity
@Table(name = "asset_style_profiles")
public class AssetStyleProfile {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "code", nullable = false, length = 60)
    private String code;

    /** 1부터 올라가는 프로필 버전 */
    @Column(name = "version", nullable = false)
    private int version;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "shader_config_json", columnDefinition = "jsonb", nullable = false)
    private String shaderConfigJson;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "material_config_json", columnDefinition = "jsonb", nullable = false)
    private String materialConfigJson;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "palette_config_json", columnDefinition = "jsonb", nullable = false)
    private String paletteConfigJson;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private DefinitionStatus status;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected AssetStyleProfile() {
    }

    public AssetStyleProfile(String code, int version, String shaderConfigJson,
            String materialConfigJson, String paletteConfigJson,
            DefinitionStatus status) {
        if (code == null || code.isBlank()) {
            throw new IllegalArgumentException("code 는 필수다");
        }
        if (version <= 0) {
            throw new IllegalArgumentException("version 은 1 이상이어야 한다: " + version);
        }
        this.code = code;
        this.version = version;
        this.shaderConfigJson = VehicleTemplate.emptyObjectIfBlank(shaderConfigJson);
        this.materialConfigJson = VehicleTemplate.emptyObjectIfBlank(materialConfigJson);
        this.paletteConfigJson = VehicleTemplate.emptyObjectIfBlank(paletteConfigJson);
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

    /** 퇴역 */
    public void retire() {
        this.status = DefinitionStatus.RETIRED;
    }

    public boolean isActive() {
        return status == DefinitionStatus.ACTIVE;
    }

    public UUID getId() { return id; }
    public String getCode() { return code; }
    public int getVersion() { return version; }
    public String getShaderConfigJson() { return shaderConfigJson; }
    public String getMaterialConfigJson() { return materialConfigJson; }
    public String getPaletteConfigJson() { return paletteConfigJson; }
    public DefinitionStatus getStatus() { return status; }
    public Instant getCreatedAt() { return createdAt; }
}
