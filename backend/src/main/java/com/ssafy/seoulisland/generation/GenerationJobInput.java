package com.ssafy.seoulisland.generation;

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
 * 생성 작업의 입력 이미지 한 장.
 *
 * <p>FRONT 는 필수, BACK · LEFT · RIGHT 는 선택이다. 한 작업 안에서 방향도 파일도 중복될 수 없다
 * ({@code uq_generation_job_input_view}, {@code uq_generation_job_input_file}).
 */
@Entity
@Table(name = "generation_job_inputs")
public class GenerationJobInput {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "generation_job_id", nullable = false)
    private GenerationJob generationJob;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "uploaded_file_id", nullable = false)
    private UploadedFile uploadedFile;

    @Enumerated(EnumType.STRING)
    @Column(name = "view_role", nullable = false, length = 10)
    private ViewRole viewRole;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected GenerationJobInput() {
    }

    public GenerationJobInput(GenerationJob generationJob, UploadedFile uploadedFile,
            ViewRole viewRole) {
        if (generationJob == null) {
            throw new IllegalArgumentException("generationJob 은 필수다");
        }
        if (uploadedFile == null) {
            throw new IllegalArgumentException("uploadedFile 은 필수다");
        }
        if (viewRole == null) {
            throw new IllegalArgumentException("viewRole 은 필수다");
        }
        this.generationJob = generationJob;
        this.uploadedFile = uploadedFile;
        this.viewRole = viewRole;
        this.createdAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    public UUID getId() { return id; }
    public GenerationJob getGenerationJob() { return generationJob; }
    public UploadedFile getUploadedFile() { return uploadedFile; }
    public ViewRole getViewRole() { return viewRole; }
    public Instant getCreatedAt() { return createdAt; }
}
