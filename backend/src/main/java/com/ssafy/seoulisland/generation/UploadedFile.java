package com.ssafy.seoulisland.generation;

import java.time.Instant;
import java.util.UUID;
import java.util.regex.Pattern;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import com.ssafy.seoulisland.identity.GamePlayer;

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
 * Object Storage 에 올린 파일 한 개 (생성 입력 원본 · worker 결과 GLB · 썸네일).
 *
 * <p>storage_key 는 API 응답에 노출하지 않는다. 미리보기는 짧은 수명의 signed URL 로만 내준다
 * (V2__mvp3_generation.sql:23).
 *
 * <p>{@code expires_at IS NULL} 은 "영구 보관"을 뜻한다. 저장(결제)에 성공하면
 * {@link #promoteToPermanent()} 로 만료를 해제한다.
 */
@Entity
@Table(name = "uploaded_files")
public class UploadedFile {

    /** 소문자 hex 64자리 (ck_uploaded_file_checksum) */
    private static final Pattern CHECKSUM_PATTERN = Pattern.compile("^[0-9a-f]{64}$");

    /** reject_reason 컬럼 길이 */
    private static final int REJECT_REASON_MAX = 80;

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    /** 올린 사람 */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "uploader_player_id", nullable = false)
    private GamePlayer uploaderPlayer;

    @Enumerated(EnumType.STRING)
    @Column(name = "purpose", nullable = false, length = 30)
    private FilePurpose purpose;

    /** 버킷 내 경로. 절대 응답에 담지 않는다. */
    @Column(name = "storage_key", nullable = false, unique = true, length = 512)
    private String storageKey;

    @Column(name = "mime_type", length = 100)
    private String mimeType;

    @Column(name = "size_bytes")
    private Long sizeBytes;

    /** SHA-256 소문자 hex 64자리 */
    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "checksum", length = 64)
    private String checksum;

    @Column(name = "width_px")
    private Integer widthPx;

    @Column(name = "height_px")
    private Integer heightPx;

    @Enumerated(EnumType.STRING)
    @Column(name = "scan_status", nullable = false, length = 20)
    private ScanStatus scanStatus;

    @Column(name = "reject_reason", length = REJECT_REASON_MAX)
    private String rejectReason;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    /** 검사(CLEAN/REJECTED)가 끝난 시각 */
    @Column(name = "finalized_at")
    private Instant finalizedAt;

    /** 보존 만료 시각. NULL 이면 영구 보관. */
    @Column(name = "expires_at")
    private Instant expiresAt;

    /** 보존 기간이 지나 실제 파일을 지운 시각. 행과 계보는 남는다 (V5 참고). */
    @Column(name = "purged_at")
    private Instant purgedAt;

    protected UploadedFile() {
    }

    /**
     * presigned PUT 을 내주면서 PENDING 상태로 만든다.
     *
     * @param expiresAt 보존 만료 시각. 저장 전 임시 파일이면 보존 기간을 넣고, 처음부터 영구면 null.
     */
    public UploadedFile(GamePlayer uploaderPlayer, FilePurpose purpose, String storageKey, Instant expiresAt) {
        if (uploaderPlayer == null) {
            throw new IllegalArgumentException("uploaderPlayer 는 필수다");
        }
        if (purpose == null) {
            throw new IllegalArgumentException("purpose 는 필수다");
        }
        if (storageKey == null || storageKey.isBlank()) {
            throw new IllegalArgumentException("storageKey 는 필수다");
        }
        this.uploaderPlayer = uploaderPlayer;
        this.purpose = purpose;
        this.storageKey = storageKey;
        this.scanStatus = ScanStatus.PENDING;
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
     * presign 때 클라이언트가 "올리겠다"고 선언한 값을 적어 둔다.
     *
     * <p>PENDING 동안 {@code mime_type} · {@code size_bytes} · {@code checksum} 은
     * <b>선언값</b>이다. finalize 가 스토리지의 실제 object 와 대조한 뒤
     * {@link #markClean} 으로 실측값을 덮어쓴다. 선언값은 그 자체로는 아무 권한도 주지 않는다.
     *
     * <p>PENDING 상태에서만 부를 수 있다. 이미 끝난 파일의 기대값을 바꿔
     * 검사를 우회하는 길을 막는다.
     */
    public void declareExpected(String mimeType, long sizeBytes, String checksum) {
        if (scanStatus != ScanStatus.PENDING || finalizedAt != null) {
            throw new IllegalStateException("검사가 끝난 파일의 선언값은 바꿀 수 없다: " + scanStatus);
        }
        if (mimeType == null || mimeType.isBlank()) {
            throw new IllegalArgumentException("mimeType 은 필수다");
        }
        if (sizeBytes <= 0) {
            throw new IllegalArgumentException("sizeBytes 는 0보다 커야 한다: " + sizeBytes);
        }
        if (checksum == null || !CHECKSUM_PATTERN.matcher(checksum).matches()) {
            throw new IllegalArgumentException("checksum 은 소문자 hex 64자리여야 한다");
        }
        this.mimeType = mimeType;
        this.sizeBytes = sizeBytes;
        this.checksum = checksum;
    }

    /**
     * 검사 통과 처리.
     *
     * <p>{@code ck_uploaded_file_clean_complete} 때문에 CLEAN 으로 올라가려면
     * mime_type · size_bytes · checksum 이 모두 있어야 한다. 여기서 먼저 막는다.
     */
    public void markClean(String mimeType, long sizeBytes, String checksum,
            Integer widthPx, Integer heightPx, Instant finalizedAt) {
        if (mimeType == null || mimeType.isBlank()) {
            throw new IllegalArgumentException("CLEAN 파일은 mimeType 이 있어야 한다");
        }
        if (sizeBytes <= 0) {
            throw new IllegalArgumentException("sizeBytes 는 0보다 커야 한다: " + sizeBytes);
        }
        if (checksum == null || !CHECKSUM_PATTERN.matcher(checksum).matches()) {
            throw new IllegalArgumentException("checksum 은 소문자 hex 64자리여야 한다");
        }
        if (widthPx != null && widthPx <= 0) {
            throw new IllegalArgumentException("widthPx 는 0보다 커야 한다: " + widthPx);
        }
        if (heightPx != null && heightPx <= 0) {
            throw new IllegalArgumentException("heightPx 는 0보다 커야 한다: " + heightPx);
        }
        if (finalizedAt == null) {
            throw new IllegalArgumentException("finalizedAt 은 필수다");
        }
        this.mimeType = mimeType;
        this.sizeBytes = sizeBytes;
        this.checksum = checksum;
        this.widthPx = widthPx;
        this.heightPx = heightPx;
        this.scanStatus = ScanStatus.CLEAN;
        this.rejectReason = null;
        this.finalizedAt = finalizedAt;
    }

    /**
     * 검사 거부 처리.
     *
     * <p>사유는 컬럼 길이(80자)에 맞춰 잘라 담는다. worker 가 긴 문자열을 넘겨도 쓰기가 실패하지 않는다.
     */
    public void markRejected(String reason, Instant finalizedAt) {
        if (finalizedAt == null) {
            throw new IllegalArgumentException("finalizedAt 은 필수다");
        }
        this.scanStatus = ScanStatus.REJECTED;
        this.rejectReason = truncate(reason);
        this.finalizedAt = finalizedAt;
    }

    /** 저장(결제) 성공 -> 보존 만료 해제 (영구 보관) */
    public void promoteToPermanent() {
        this.expiresAt = null;
    }

    /**
     * 보존 기간이 지나 실제 파일을 지웠다.
     *
     * <p>행은 남긴다. 구매한 자산의 계보가 이 행을 거쳐 원본 사진까지 이어지기 때문이다
     * (docs/mvp.md:444). 사용자 사진 자체는 스토리지에서 사라진다.
     */
    public void markPurged(Instant purgedAt) {
        if (purgedAt == null) {
            throw new IllegalArgumentException("purgedAt 은 필수다");
        }
        this.purgedAt = purgedAt;
    }

    /** 실제 파일이 아직 스토리지에 있는가. 미리보기를 줄 수 있는지 판단에 쓴다. */
    public boolean isAvailable() {
        return purgedAt == null;
    }

    public boolean isClean() {
        return scanStatus == ScanStatus.CLEAN;
    }

    public boolean isFinalized() {
        return finalizedAt != null;
    }

    private static String truncate(String reason) {
        if (reason == null || reason.isBlank()) {
            return null;
        }
        return reason.length() <= REJECT_REASON_MAX ? reason : reason.substring(0, REJECT_REASON_MAX);
    }

    public UUID getId() { return id; }
    public GamePlayer getUploaderPlayer() { return uploaderPlayer; }
    public FilePurpose getPurpose() { return purpose; }
    public String getStorageKey() { return storageKey; }
    public String getMimeType() { return mimeType; }
    public Long getSizeBytes() { return sizeBytes; }
    public String getChecksum() { return checksum; }
    public Integer getWidthPx() { return widthPx; }
    public Integer getHeightPx() { return heightPx; }
    public ScanStatus getScanStatus() { return scanStatus; }
    public String getRejectReason() { return rejectReason; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getFinalizedAt() { return finalizedAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getPurgedAt() { return purgedAt; }
}
