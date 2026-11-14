package com.ssafy.seoulisland.generation;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.UUID;
import java.util.regex.Pattern;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import com.ssafy.seoulisland.economy.BusinessOperation;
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
 * AI 생성 작업 한 건.
 *
 * <p>worker 가 {@code FOR UPDATE SKIP LOCKED} 로 QUEUED 행을 집어 lease 를 잡고,
 * heartbeat 를 올리며 파이프라인을 전진시킨다. lease_token 평문은 저장하지 않고
 * claim 응답으로 1회만 전달한 뒤 해시만 남긴다 (V2__mvp3_generation.sql:98).
 *
 * <p>이 클래스의 상태 전이 메서드는 어떤 경로로 호출해도 다음 두 CHECK 를 깨지 않는다.
 * <ul>
 *   <li>{@code ck_generation_job_lease_complete} — leased_by · lease_token_hash ·
 *       lease_expires_at 셋은 항상 함께 채워지거나 함께 비워진다.</li>
 *   <li>{@code ck_generation_job_terminal_finished} — 종료 상태면 finished_at 이 반드시 있다.</li>
 * </ul>
 *
 * <p>시스템 재시도({@code attemptCount})와 사용자 재생성({@code userRetryCount})은 분리한다 (D-17).
 */
@Entity
@Table(name = "generation_jobs")
public class GenerationJob {

    /** 소문자 hex 64자리 (ck_generation_job_lease_hash) */
    private static final Pattern LEASE_HASH_PATTERN = Pattern.compile("^[0-9a-f]{64}$");

    /** error_message 컬럼 길이 */
    private static final int ERROR_MESSAGE_MAX = 500;

    /** error_code 컬럼 길이 */
    private static final int ERROR_CODE_MAX = 60;

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    /** 요청한 플레이어. 진행 중 작업은 1인 1건이다 (uq_generation_job_active_requester). */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "requester_player_id", nullable = false)
    private GamePlayer requesterPlayer;

    @Enumerated(EnumType.STRING)
    @Column(name = "job_type", nullable = false, length = 30)
    private JobType jobType;

    /** 생성 프로필 (generation_profiles.code). 종류별 규격 · 검사 기준을 고른다. */
    @Column(name = "profile_code", length = 40)
    private String profileCode;

    /** 요청 시점에 고정한 기능 템플릿 버전. 차량 작업만 있다 (ck_generation_job_vehicle_template). */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "vehicle_template_id")
    private VehicleTemplate vehicleTemplate;

    /** 요청 시점에 고정한 스타일 프로필 버전 */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "style_profile_id", nullable = false)
    private AssetStyleProfile styleProfile;

    @Column(name = "model_name", nullable = false, length = 80)
    private String modelName;

    @Column(name = "model_version", nullable = false, length = 80)
    private String modelVersion;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private JobStatus status;

    /** 0~100. SQL 은 SMALLINT 이므로 short 로 둔다. */
    @Column(name = "progress_percent", nullable = false)
    private short progressPercent;

    @Column(name = "error_code", length = ERROR_CODE_MAX)
    private String errorCode;

    @Column(name = "error_message", length = ERROR_MESSAGE_MAX)
    private String errorMessage;

    /** 시스템 자동 재시도 횟수 */
    @Column(name = "attempt_count", nullable = false)
    private int attemptCount;

    /** 사용자가 누른 재생성 횟수 */
    @Column(name = "user_retry_count", nullable = false)
    private int userRetryCount;

    @Column(name = "cancel_requested_at")
    private Instant cancelRequestedAt;

    /** lease 를 잡은 worker id */
    @Column(name = "leased_by", length = 80)
    private String leasedBy;

    /** lease 토큰의 SHA-256 소문자 hex. 평문은 저장하지 않는다. */
    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "lease_token_hash", length = 64)
    private String leaseTokenHash;

    @Column(name = "lease_expires_at")
    private Instant leaseExpiresAt;

    @Column(name = "heartbeat_at")
    private Instant heartbeatAt;

    /** 시스템 재시도로 돌아온 작업을 이 시각 전에는 집지 않는다 (V13). null 이면 바로 집을 수 있다. */
    @Column(name = "next_attempt_at")
    private Instant nextAttemptAt;

    /** 생성 요청을 멱등하게 만든 업무 작업 (있을 때만) */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "request_operation_id")
    private BusinessOperation requestOperation;

    /**
     * 생성 모드 (AI 자동차 2단계). 접수 때 정하고 바꾸지 않는다 — 재시도 · 복구 · 저장이 모두 같은 값을 본다.
     * 이 컬럼 전 행과 mode 를 보내지 않은 요청 · 운영자 작업은 LEGACY 다 (ck_generation_job_mode).
     */
    @Enumerated(EnumType.STRING)
    @Column(name = "generation_mode", nullable = false, length = 20)
    private GenerationMode generationMode = GenerationMode.LEGACY;

    @Column(name = "same_subject_confirmed")
    private Boolean sameSubjectConfirmed;
    @Column(name="admission_protocol_version")
    private Integer admissionProtocolVersion;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "started_at")
    private Instant startedAt;

    @Column(name = "finished_at")
    private Instant finishedAt;

    protected GenerationJob() {
    }

    public GenerationJob(GamePlayer requesterPlayer, JobType jobType, VehicleTemplate vehicleTemplate,
            AssetStyleProfile styleProfile, String modelName, String modelVersion,
            BusinessOperation requestOperation) {
        this(requesterPlayer, jobType, jobType == null ? null : jobType.defaultProfileCode(), vehicleTemplate,
                styleProfile, modelName, modelVersion, requestOperation);
    }

    /**
     * 프로필을 지정해 만든다. 차량 작업은 템플릿이 필수이고, 다른 종류는 템플릿 없이 프로필 기준으로 검사된다.
     */
    public GenerationJob(GamePlayer requesterPlayer, JobType jobType, String profileCode,
            VehicleTemplate vehicleTemplate, AssetStyleProfile styleProfile, String modelName, String modelVersion,
            BusinessOperation requestOperation) {
        if (requesterPlayer == null) {
            throw new IllegalArgumentException("requesterPlayer 는 필수다");
        }
        if (jobType == null) {
            throw new IllegalArgumentException("jobType 은 필수다");
        }
        if (vehicleTemplate == null && jobType == JobType.IMAGE_TO_VEHICLE) {
            throw new IllegalArgumentException("vehicleTemplate 은 필수다");
        }
        if (profileCode == null || profileCode.isBlank()) {
            throw new IllegalArgumentException("profileCode 는 필수다");
        }
        if (styleProfile == null) {
            throw new IllegalArgumentException("styleProfile 은 필수다");
        }
        if (modelName == null || modelName.isBlank()) {
            throw new IllegalArgumentException("modelName 은 필수다");
        }
        if (modelVersion == null || modelVersion.isBlank()) {
            throw new IllegalArgumentException("modelVersion 은 필수다");
        }
        this.requesterPlayer = requesterPlayer;
        this.jobType = jobType;
        this.profileCode = profileCode;
        this.vehicleTemplate = vehicleTemplate;
        this.styleProfile = styleProfile;
        this.modelName = modelName;
        this.modelVersion = modelVersion;
        this.requestOperation = requestOperation;
        this.status = JobStatus.QUEUED;
        this.progressPercent = 0;
        this.attemptCount = 0;
        this.userRetryCount = 0;
        this.createdAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    /** 아직 진행 중인가 (QUEUED · PREPROCESSING · GENERATING · STYLING · OPTIMIZING · VALIDATING) */
    public boolean isActive() {
        return status.isActive();
    }

    /** 종료되었는가 (SUCCEEDED · FAILED · TIMEOUT · CANCELLED) */
    public boolean isTerminal() {
        return status.isTerminal();
    }

    /**
     * worker 가 작업을 집어 lease 를 잡는다.
     *
     * <p>세 lease 컬럼을 한꺼번에 채우므로 {@code ck_generation_job_lease_complete} 를 만족한다.
     * QUEUED 였다면 PREPROCESSING 으로 올리고, started_at 이 비어 있으면 지금으로 채운다.
     *
     * @throws IllegalStateException 이미 종료된 작업일 때
     */
    public void assignLease(String workerId, String leaseTokenHash, Instant expiresAt, Instant now) {
        if (workerId == null || workerId.isBlank()) {
            throw new IllegalArgumentException("workerId 는 필수다");
        }
        if (leaseTokenHash == null || !LEASE_HASH_PATTERN.matcher(leaseTokenHash).matches()) {
            throw new IllegalArgumentException("leaseTokenHash 는 소문자 hex 64자리여야 한다");
        }
        if (expiresAt == null) {
            throw new IllegalArgumentException("expiresAt 은 필수다");
        }
        if (now == null) {
            throw new IllegalArgumentException("now 는 필수다");
        }
        if (status.isTerminal()) {
            throw new IllegalStateException("이미 종료된 작업에는 lease 를 줄 수 없다: " + status);
        }
        this.leasedBy = workerId;
        this.leaseTokenHash = leaseTokenHash;
        this.leaseExpiresAt = expiresAt;
        this.heartbeatAt = now;
        if (this.startedAt == null) {
            this.startedAt = now;
        }
        if (this.status == JobStatus.QUEUED) {
            this.status = JobStatus.PREPROCESSING;
        }
        this.nextAttemptAt = null;
    }

    /** lease 세 컬럼을 함께 비운다 (ck_generation_job_lease_complete). */
    public void clearLease() {
        this.leasedBy = null;
        this.leaseTokenHash = null;
        this.leaseExpiresAt = null;
    }

    /**
     * 이 worker 가 들고 있는 lease 가 아직 유효한지 본다.
     *
     * <p>worker id 가 같고, 토큰 해시가 같고, 만료 시각이 {@code now} 보다 뒤여야 한다.
     * 해시 비교는 길이·내용 모두에 대해 조기 반환하지 않는 {@link MessageDigest#isEqual} 로 한다.
     */
    public boolean matchesLease(String workerId, String leaseTokenHash, Instant now) {
        if (this.leasedBy == null || this.leaseTokenHash == null || this.leaseExpiresAt == null) {
            return false;
        }
        if (workerId == null || leaseTokenHash == null || now == null) {
            return false;
        }
        if (!this.leasedBy.equals(workerId)) {
            return false;
        }
        boolean hashMatches = MessageDigest.isEqual(
                this.leaseTokenHash.getBytes(StandardCharsets.US_ASCII),
                leaseTokenHash.getBytes(StandardCharsets.US_ASCII));
        return hashMatches && this.leaseExpiresAt.isAfter(now);
    }

    /**
     * 파이프라인을 전진시키고 heartbeat 를 갱신한다.
     *
     * <p>허용 전이는 "진행 상태 -&gt; 같거나 더 뒤의 진행 상태"뿐이다.
     * 종료 상태로 가려면 {@link #succeed(Instant)} · {@link #fail(String, String, Instant)} ·
     * {@link #timeout(Instant)} · {@link #cancel(Instant)} 를 쓴다.
     *
     * @throws IllegalStateException 종료 상태로 가려 할 때, 이미 종료된 작업일 때,
     *                               또는 파이프라인을 거꾸로 돌리려 할 때
     */
    public void progress(JobStatus next, int percent, Instant now) {
        if (next == null) {
            throw new IllegalArgumentException("next 는 필수다");
        }
        if (now == null) {
            throw new IllegalArgumentException("now 는 필수다");
        }
        if (percent < 0 || percent > 100) {
            throw new IllegalArgumentException("progressPercent 는 0~100 이어야 한다: " + percent);
        }
        if (!next.isActive()) {
            throw new IllegalStateException("progress() 로는 종료 상태로 갈 수 없다: " + next);
        }
        if (status.isTerminal()) {
            throw new IllegalStateException("이미 종료된 작업은 진행할 수 없다: " + status);
        }
        if (next.pipelineOrder() < status.pipelineOrder()) {
            throw new IllegalStateException("파이프라인을 되돌릴 수 없다: " + status + " -> " + next);
        }
        this.status = next;
        this.progressPercent = (short) percent;
        this.heartbeatAt = now;
    }

    /** 성공 종료. finished_at 을 채우고 lease 를 반납한다. */
    public void succeed(Instant now) {
        finish(JobStatus.SUCCEEDED, now);
        this.progressPercent = 100;
    }

    /** 실패 종료. 사유를 기록하고 finished_at 을 채운 뒤 lease 를 반납한다. */
    public void fail(String errorCode, String errorMessage, Instant now) {
        this.errorCode = truncate(errorCode, ERROR_CODE_MAX);
        this.errorMessage = truncate(errorMessage, ERROR_MESSAGE_MAX);
        finish(JobStatus.FAILED, now);
    }

    /** lease · heartbeat 만료로 회수. */
    public void timeout(Instant now) {
        finish(JobStatus.TIMEOUT, now);
    }

    /** 취소 확정. */
    public void cancel(Instant now) {
        finish(JobStatus.CANCELLED, now);
    }

    /**
     * 다시 대기열로 보낸다 (시스템 재시도).
     *
     * <p>QUEUED 로 되돌리고 진행률·종료시각을 지우며 lease 를 반납한다.
     * finished_at 을 지우기 전에 상태를 QUEUED 로 바꾸므로
     * {@code ck_generation_job_terminal_finished} 는 깨지지 않는다.
     */
    public void requeue(Instant now) {
        requeue(now, null);
    }

    /**
     * 다시 대기열로 보내되 {@code notBefore} 전에는 집히지 않게 한다 (시스템 재시도 backoff).
     *
     * <p>일시적 장애는 바로 다시 집으면 같은 이유로 또 실패하기 쉽다. 간격은 호출자가
     * {@code GenerationProperties#systemRetryDelay} 로 정한다. {@code null} 이면 바로 집을 수 있다.
     */
    public void requeue(Instant now, Instant notBefore) {
        if (now == null) {
            throw new IllegalArgumentException("now 는 필수다");
        }
        this.status = JobStatus.QUEUED;
        this.progressPercent = 0;
        this.finishedAt = null;
        this.attemptCount++;
        this.heartbeatAt = now;
        this.nextAttemptAt = notBefore;
        clearLease();
    }

    /** 사용자 재생성 횟수를 올린다 (D-17: 시스템 재시도와 분리). */
    public void incrementUserRetry() {
        this.userRetryCount++;
    }

    /**
     * 사용자가 다시 만들어 달라고 했다 (D-17: 시스템 재시도와 예산을 나눈다).
     *
     * <p>{@link #requeue} 와 달리 시스템 재시도 횟수 {@code attempt_count} 를 0 으로 되돌리고
     * 지난 오류를 지운다. 사용자 재생성은 새로운 시도 묶음이다. 앞 시도에서 쓴 시스템 재시도
     * 예산을 물려받으면 worker 가 한 번도 고쳐 볼 기회 없이 FAILED 로 떨어진다.
     */
    public void requeueForUserRetry(Instant now) {
        requeue(now);
        this.attemptCount = 0;
        this.errorCode = null;
        this.errorMessage = null;
        incrementUserRetry();
    }

    /**
     * 운영자가 다시 돌린다 (관리자 화면, 8번 3단계).
     *
     * <p>시스템 재시도 예산을 새로 주고 지난 오류 · 취소 요청을 지운다. 사용자 재생성 횟수는 건드리지 않는다
     * (운영자 판단이지 사용자가 쓴 기회가 아니다).
     */
    public void requeueByOperator(Instant now) {
        requeue(now);
        this.attemptCount = 0;
        this.errorCode = null;
        this.errorMessage = null;
        this.cancelRequestedAt = null;
    }

    /** 취소 요청 접수. 이미 접수했으면 처음 시각을 유지한다. */
    public void requestCancel(Instant now) {
        if (now == null) {
            throw new IllegalArgumentException("now 는 필수다");
        }
        if (this.cancelRequestedAt == null) {
            this.cancelRequestedAt = now;
        }
    }

    /** 취소 요청이 들어와 있는가 (worker 가 다음 heartbeat 때 확인한다) */
    public boolean cancelRequested() {
        return cancelRequestedAt != null;
    }

    private void finish(JobStatus terminal, Instant now) {
        if (now == null) {
            throw new IllegalArgumentException("now 는 필수다");
        }
        this.status = terminal;
        this.finishedAt = now;
        this.nextAttemptAt = null;
        clearLease();
    }

    private static String truncate(String value, int max) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.length() <= max ? value : value.substring(0, max);
    }

    public UUID getId() { return id; }
    public GamePlayer getRequesterPlayer() { return requesterPlayer; }
    public JobType getJobType() { return jobType; }
    public String getProfileCode() { return profileCode; }
    public VehicleTemplate getVehicleTemplate() { return vehicleTemplate; }
    public AssetStyleProfile getStyleProfile() { return styleProfile; }
    public String getModelName() { return modelName; }
    public String getModelVersion() { return modelVersion; }
    public JobStatus getStatus() { return status; }
    public int getProgressPercent() { return progressPercent; }
    public String getErrorCode() { return errorCode; }
    public String getErrorMessage() { return errorMessage; }
    public int getAttemptCount() { return attemptCount; }
    public int getUserRetryCount() { return userRetryCount; }
    public Instant getCancelRequestedAt() { return cancelRequestedAt; }
    public String getLeasedBy() { return leasedBy; }
    public Instant getLeaseExpiresAt() { return leaseExpiresAt; }
    public Instant getHeartbeatAt() { return heartbeatAt; }
    public Instant getNextAttemptAt() { return nextAttemptAt; }
    public BusinessOperation getRequestOperation() { return requestOperation; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getStartedAt() { return startedAt; }
    public Instant getFinishedAt() { return finishedAt; }
    public GenerationMode getGenerationMode() { return generationMode; }
    public Boolean getSameSubjectConfirmed() { return sameSubjectConfirmed; }
    public Integer getAdmissionProtocolVersion() { return admissionProtocolVersion; }
    public void admitToProtocol(int version) {
        if(version!=3) throw new IllegalArgumentException("Unsupported admission protocol");
        admissionProtocolVersion=version;
    }

    public GenerationJob withSameSubjectConfirmation(Boolean value) {
        if (id != null) throw new IllegalStateException("이미 저장된 입력 확인은 바꿀 수 없습니다");
        sameSubjectConfirmed = value;
        return this;
    }

    /**
     * 접수 직후(저장 전)에만 모드를 정한다. 저장된 작업의 모드는 바꾸지 않는다 — 재시도가 원래 모드를 지키게.
     */
    public GenerationJob withGenerationMode(GenerationMode mode) {
        if (mode == null) {
            throw new IllegalArgumentException("generationMode 는 필수다");
        }
        if (id != null) {
            throw new IllegalStateException("이미 저장된 작업의 모드는 바꿀 수 없다");
        }
        this.generationMode = mode;
        return this;
    }
}
