package com.ssafy.seoulisland.economy;

import java.time.Instant;
import java.util.UUID;

import com.ssafy.seoulisland.generation.GenerationJob;
import com.ssafy.seoulisland.generation.JobStatus;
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
 * AI 자동차 생성 비용 한 건 (작업의 한 시도에 대한 차감과 그 정산).
 *
 * <p>코인 이동 자체는 {@link CoinTransaction} 원장에 남고, 이 행은 "그 차감이 지금 어떤
 * 상태인가"를 기록한다. 거래 내역을 묻는 질문 — 누가(player), 어떤 작업(job)에, 얼마를,
 * 어떤 결과로(status), 언제(created/settled) — 에 이 행 하나로 답할 수 있다.
 *
 * <p>상태 전이는 {@code HELD -> CAPTURED} 또는 {@code HELD -> REFUNDED} 한 번뿐이다.
 * 이미 정산된 행을 다시 정산하려 하면 예외를 던진다. 호출자는 HELD 행을 잠근 뒤에만 부른다.
 *
 * <p>테이블 {@code generation_charges} (V19__generation_charges.sql).
 */
@Entity
@Table(name = "generation_charges")
public class GenerationCharge {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "generation_job_id", nullable = false)
    private GenerationJob generationJob;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "player_id", nullable = false)
    private GamePlayer player;

    /** 0 = 최초 생성, n = n번째 사용자 재생성. */
    @Column(name = "charge_seq", nullable = false)
    private int chargeSeq;

    /** 차감한 금액 (양수). 서버 설정에서 왔고 클라이언트 값이 아니다. */
    @Column(name = "amount", nullable = false)
    private long amount;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private GenerationChargeStatus status;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "business_operation_id")
    private BusinessOperation businessOperation;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "debit_transaction_id", nullable = false)
    private CoinTransaction debitTransaction;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "refund_transaction_id")
    private CoinTransaction refundTransaction;

    @Enumerated(EnumType.STRING)
    @Column(name = "settled_job_status", length = 20)
    private JobStatus settledJobStatus;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "settled_at")
    private Instant settledAt;

    protected GenerationCharge() {
    }

    public GenerationCharge(GenerationJob generationJob, GamePlayer player, int chargeSeq, long amount,
            BusinessOperation businessOperation, CoinTransaction debitTransaction) {
        if (amount <= 0) {
            throw new IllegalArgumentException("생성 비용은 1 이상이어야 합니다: " + amount);
        }
        if (chargeSeq < 0) {
            throw new IllegalArgumentException("chargeSeq 는 0 이상이어야 합니다: " + chargeSeq);
        }
        this.generationJob = generationJob;
        this.player = player;
        this.chargeSeq = chargeSeq;
        this.amount = amount;
        this.businessOperation = businessOperation;
        this.debitTransaction = debitTransaction;
        this.status = GenerationChargeStatus.HELD;
        this.createdAt = Instant.now();
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    public boolean isHeld() {
        return status == GenerationChargeStatus.HELD;
    }

    /** 성공 확정. 코인은 접수 때 이미 빠졌으므로 상태만 바꾼다. */
    public void capture(JobStatus jobStatus, Instant now) {
        requireHeld();
        this.status = GenerationChargeStatus.CAPTURED;
        this.settledJobStatus = jobStatus;
        this.settledAt = now;
    }

    /** 실패·시간 초과·취소 환불. 돌려준 원장을 함께 묶는다. */
    public void refund(CoinTransaction refundTransaction, JobStatus jobStatus, Instant now) {
        requireHeld();
        if (refundTransaction == null) {
            throw new IllegalArgumentException("환불 원장은 필수다");
        }
        this.status = GenerationChargeStatus.REFUNDED;
        this.refundTransaction = refundTransaction;
        this.settledJobStatus = jobStatus;
        this.settledAt = now;
    }

    private void requireHeld() {
        if (status != GenerationChargeStatus.HELD) {
            throw new IllegalStateException("이미 정산된 생성 비용이다: " + id + " " + status);
        }
    }

    public UUID getId() { return id; }
    public GenerationJob getGenerationJob() { return generationJob; }
    public GamePlayer getPlayer() { return player; }
    public int getChargeSeq() { return chargeSeq; }
    public long getAmount() { return amount; }
    public GenerationChargeStatus getStatus() { return status; }
    public BusinessOperation getBusinessOperation() { return businessOperation; }
    public CoinTransaction getDebitTransaction() { return debitTransaction; }
    public CoinTransaction getRefundTransaction() { return refundTransaction; }
    public JobStatus getSettledJobStatus() { return settledJobStatus; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getSettledAt() { return settledAt; }
}
