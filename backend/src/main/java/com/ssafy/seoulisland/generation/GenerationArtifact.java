package com.ssafy.seoulisland.generation;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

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
 * 생성 결과물 (결제 전 임시 미리보기).
 *
 * <p>한 작업에 하나만 생긴다 ({@code uq_generation_artifact_job}).
 * PASSED 인 결과물만 저장(결제)할 수 있고, PASSED 가 되려면 폴리곤 수 · 파일 크기 ·
 * 가로/세로/길이 실측값이 모두 있어야 한다 ({@code ck_generation_artifact_passed_measured}).
 * 치수 단위는 미터이고 SQL 은 {@code NUMERIC(8,3)} 이라 {@link BigDecimal} 로 받는다.
 *
 * <p>{@code expires_at IS NULL} 이면 영구 보관이다.
 */
@Entity
@Table(name = "generation_artifacts")
public class GenerationArtifact {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "generation_job_id", nullable = false, unique = true)
    private GenerationJob generationJob;

    /** 결과 GLB 파일 */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "model_file_id", nullable = false)
    private UploadedFile modelFile;

    /** 미리보기 썸네일 (없을 수 있다) */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "thumbnail_file_id")
    private UploadedFile thumbnailFile;

    @Enumerated(EnumType.STRING)
    @Column(name = "validation_status", nullable = false, length = 20)
    private ValidationStatus validationStatus;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "validation_report_json", columnDefinition = "jsonb", nullable = false)
    private String validationReportJson;

    @Column(name = "polygon_count")
    private Integer polygonCount;

    @Column(name = "file_size_bytes")
    private Long fileSizeBytes;

    /** 가로 (m) */
    @Column(name = "width_m", precision = 8, scale = 3)
    private BigDecimal widthM;

    /** 높이 (m) */
    @Column(name = "height_m", precision = 8, scale = 3)
    private BigDecimal heightM;

    /** 길이 (m) */
    @Column(name = "length_m", precision = 8, scale = 3)
    private BigDecimal lengthM;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    /** 보존 만료 시각. NULL 이면 영구 보관. */
    @Column(name = "expires_at")
    private Instant expiresAt;

    protected GenerationArtifact() {
    }

    public GenerationArtifact(GenerationJob generationJob, UploadedFile modelFile,
            UploadedFile thumbnailFile, Instant expiresAt) {
        if (generationJob == null) {
            throw new IllegalArgumentException("generationJob 은 필수다");
        }
        if (modelFile == null) {
            throw new IllegalArgumentException("modelFile 은 필수다");
        }
        this.generationJob = generationJob;
        this.modelFile = modelFile;
        this.thumbnailFile = thumbnailFile;
        this.validationStatus = ValidationStatus.PENDING;
        this.validationReportJson = "{}";
        this.createdAt = Instant.now();
        this.expiresAt = expiresAt;
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    /**
     * 검증 결과를 기록한다.
     *
     * <p>PASSED 로 올리려면 실측값 다섯 개가 모두 있어야 한다
     * ({@code ck_generation_artifact_passed_measured}). 여기서 먼저 막는다.
     */
    public void markValidated(ValidationStatus status, String reportJson, Integer polygonCount,
            Long fileSizeBytes, BigDecimal widthM, BigDecimal heightM, BigDecimal lengthM) {
        if (status == null) {
            throw new IllegalArgumentException("validationStatus 는 필수다");
        }
        if (polygonCount != null && polygonCount < 0) {
            throw new IllegalArgumentException("polygonCount 는 0 이상이어야 한다: " + polygonCount);
        }
        if (fileSizeBytes != null && fileSizeBytes <= 0) {
            throw new IllegalArgumentException("fileSizeBytes 는 0보다 커야 한다: " + fileSizeBytes);
        }
        requirePositive(widthM, "widthM");
        requirePositive(heightM, "heightM");
        requirePositive(lengthM, "lengthM");
        if (status == ValidationStatus.PASSED
                && (polygonCount == null || fileSizeBytes == null
                        || widthM == null || heightM == null || lengthM == null)) {
            throw new IllegalArgumentException("PASSED 는 폴리곤 수 · 파일 크기 · 치수가 모두 있어야 한다");
        }
        this.validationStatus = status;
        this.validationReportJson = (reportJson == null || reportJson.isBlank()) ? "{}" : reportJson;
        this.polygonCount = polygonCount;
        this.fileSizeBytes = fileSizeBytes;
        this.widthM = widthM;
        this.heightM = heightM;
        this.lengthM = lengthM;
    }

    /**
     * 같은 작업을 다시 돌려 새 결과가 왔다 (사용자 재생성).
     *
     * <p>작업당 artifact 는 하나다({@code uq_generation_artifact_job}). 행을 재사용하되 이전 시도의
     * 파일을 계속 가리키면, 검사에 떨어진 옛 GLB 가 새 검사 결과(PASSED)를 달고 저장 · 주행 ·
     * 거래로 넘어간다. 그래서 파일을 바꾸고 검사 전 상태로 되돌린 뒤 {@link #markValidated} 를 받는다.
     */
    public void replaceResult(UploadedFile modelFile, UploadedFile thumbnailFile, Instant expiresAt) {
        if (modelFile == null) {
            throw new IllegalArgumentException("modelFile 은 필수다");
        }
        this.modelFile = modelFile;
        this.thumbnailFile = thumbnailFile;
        this.validationStatus = ValidationStatus.PENDING;
        this.validationReportJson = "{}";
        this.polygonCount = null;
        this.fileSizeBytes = null;
        this.widthM = null;
        this.heightM = null;
        this.lengthM = null;
        this.expiresAt = expiresAt;
    }

    /** 저장(결제) 성공 -> 보존 만료 해제 (영구 보관) */
    public void promoteToPermanent() {
        this.expiresAt = null;
    }

    public boolean isPassed() {
        return validationStatus == ValidationStatus.PASSED;
    }

    private static void requirePositive(BigDecimal value, String name) {
        if (value != null && value.signum() <= 0) {
            throw new IllegalArgumentException(name + " 은 0보다 커야 한다: " + value);
        }
    }

    public UUID getId() { return id; }
    public GenerationJob getGenerationJob() { return generationJob; }
    public UploadedFile getModelFile() { return modelFile; }
    public UploadedFile getThumbnailFile() { return thumbnailFile; }
    public ValidationStatus getValidationStatus() { return validationStatus; }
    public String getValidationReportJson() { return validationReportJson; }
    public Integer getPolygonCount() { return polygonCount; }
    public Long getFileSizeBytes() { return fileSizeBytes; }
    public BigDecimal getWidthM() { return widthM; }
    public BigDecimal getHeightM() { return heightM; }
    public BigDecimal getLengthM() { return lengthM; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
}
