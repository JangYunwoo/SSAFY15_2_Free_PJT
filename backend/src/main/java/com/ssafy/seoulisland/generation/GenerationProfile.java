package com.ssafy.seoulisland.generation;

import java.time.Instant;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * 2D→3D 생성 공통 프로필 (8번 작업 추가할 일 1단계).
 *
 * <p>대기열 · lease · 재시도 · 검사기는 하나이고, 종류마다 다른 것(입력 규격 · 출력 종류 · 상한 · 축 · 전용 검사 ·
 * 비용 · 하루 상한 · 누가 만들 수 있나)만 이 행의 데이터다.
 *
 * <p>{@link #limitConfigJson} 이 비어 있으면 {@link #vehicleTemplateCode} 의 차량 템플릿 기준을 쓴다 (차량 프로필).
 */
@Entity
@Table(name = "generation_profiles")
public class GenerationProfile {

    public static final String VEHICLE = "VEHICLE";
    public static final String FISH = "FISH";
    public static final String PHOTO_STYLE_ANALYSIS = "PHOTO_STYLE_ANALYSIS";

    /** 프로필 종류 (ck_generation_profile_kind) */
    public enum Kind { VEHICLE, FURNITURE, COSMETIC, FISH, PHOTO_ANALYSIS }

    /** 결과물 종류 (ck_generation_profile_output) */
    public enum OutputKind { GLB, JSON }

    /** 누가 만들 수 있나 (ck_generation_profile_creator) */
    public enum Creator { USER, OPERATOR }

    @Id
    @Column(name = "code", length = 40)
    private String code;

    @Enumerated(EnumType.STRING)
    @Column(name = "kind", nullable = false, length = 20)
    private Kind kind;

    @Enumerated(EnumType.STRING)
    @Column(name = "job_type", nullable = false, length = 30)
    private JobType jobType;

    @Column(name = "name", nullable = false, length = 80)
    private String name;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "input_rules_json", columnDefinition = "jsonb", nullable = false)
    private String inputRulesJson;

    @Enumerated(EnumType.STRING)
    @Column(name = "output_kind", nullable = false, length = 10)
    private OutputKind outputKind;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "limit_config_json", columnDefinition = "jsonb")
    private String limitConfigJson;

    @Column(name = "vehicle_template_code", length = 60)
    private String vehicleTemplateCode;

    @Enumerated(EnumType.STRING)
    @Column(name = "creator", nullable = false, length = 10)
    private Creator creator;

    @Column(name = "price")
    private Integer price;

    @Column(name = "daily_limit")
    private Integer dailyLimit;

    @Column(name = "enabled", nullable = false)
    private boolean enabled;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected GenerationProfile() {
    }

    /** 자기 검사 기준이 있는가. 없으면 차량 템플릿 기준을 쓴다. */
    public boolean hasOwnLimits() {
        return limitConfigJson != null && !limitConfigJson.isBlank();
    }

    public boolean operatorOnly() {
        return creator == Creator.OPERATOR;
    }

    public String getCode() { return code; }
    public Kind getKind() { return kind; }
    public JobType getJobType() { return jobType; }
    public String getName() { return name; }
    public String getInputRulesJson() { return inputRulesJson; }
    public OutputKind getOutputKind() { return outputKind; }
    public String getLimitConfigJson() { return limitConfigJson; }
    public String getVehicleTemplateCode() { return vehicleTemplateCode; }
    public Creator getCreator() { return creator; }
    public Integer getPrice() { return price; }
    public Integer getDailyLimit() { return dailyLimit; }
    public boolean isEnabled() { return enabled; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
