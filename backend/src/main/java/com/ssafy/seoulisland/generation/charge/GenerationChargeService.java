package com.ssafy.seoulisland.generation.charge;

import java.time.Instant;
import java.util.Optional;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.config.GenerationProperties;
import com.ssafy.seoulisland.economy.BusinessOperation;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.CoinTransaction;
import com.ssafy.seoulisland.economy.CoinTransactionRepository;
import com.ssafy.seoulisland.economy.GenerationCharge;
import com.ssafy.seoulisland.economy.GenerationChargeRepository;
import com.ssafy.seoulisland.generation.GenerationJob;
import com.ssafy.seoulisland.generation.GenerationJobRepository;
import com.ssafy.seoulisland.generation.JobStatus;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.global.request.RequestId;
import com.ssafy.seoulisland.identity.GamePlayer;
import com.ssafy.seoulisland.identity.GamePlayerRepository;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;

/**
 * AI 자동차 생성 비용의 차감·확정·환불 (D-26).
 *
 * <p><b>정산 정책</b>
 * <ul>
 *   <li>접수·사용자 재생성: 서버 설정 {@code app.generation.cost-coins} 만큼 즉시 차감 → HELD</li>
 *   <li>SUCCEEDED: CAPTURED. 코인은 더 움직이지 않는다.</li>
 *   <li>FAILED · TIMEOUT · CANCELLED: REFUNDED. 같은 금액을 REFUND 원장으로 돌려준다.</li>
 *   <li>시스템 자동 재시도(requeue): 정산하지 않는다. 같은 차감으로 계속 돈다.</li>
 * </ul>
 *
 * <p>모든 메서드는 호출자의 트랜잭션 안에서만 돈다({@link Propagation#MANDATORY}).
 * 작업 상태 전이와 코인 이동이 따로 커밋되면 "작업은 실패했는데 환불은 안 됨" 같은
 * 반쪽 상태가 생기기 때문이다. 둘 중 하나라도 실패하면 함께 롤백된다.
 *
 * <p><b>잠금 순서는 작업 → 생성 비용 → 지갑</b>. 저장 결제({@code SaveService})의
 * 작업 → artifact → 지갑과 같은 방향이라 서로 교착하지 않는다.
 */
@Service
public class GenerationChargeService {

    private static final Logger log = LoggerFactory.getLogger("generation.charge");

    private final GenerationChargeRepository charges;
    private final CoinTransactionRepository coinTransactions;
    private final GamePlayerRepository players;
    private final GenerationJobRepository jobs;
    private final GenerationProperties generation;
    private final MeterRegistry meters;

    public GenerationChargeService(GenerationChargeRepository charges,
            CoinTransactionRepository coinTransactions, GamePlayerRepository players,
            GenerationJobRepository jobs, GenerationProperties generation, MeterRegistry meters) {
        this.charges = charges;
        this.coinTransactions = coinTransactions;
        this.players = players;
        this.jobs = jobs;
        this.generation = generation;
        this.meters = meters;
    }

    /** 지금 생성 1회 비용. 서버 설정이 유일한 출처다. */
    public long price() {
        return generation.costCoins();
    }

    /**
     * 잔액이 비용 이상인지 미리 본다. 작업 행을 만들기 전에 빨리 거절하려는 용도다.
     *
     * <p>{@code wallet} 은 {@code findByIdForUpdate} 로 잠근 행이어야 한다. 잠그지 않은 값으로
     * 판단하면 동시에 들어온 두 요청이 같은 잔액을 보고 둘 다 통과한다.
     */
    public void requireAffordable(GamePlayer wallet) {
        long price = price();
        if (price > 0 && wallet.getCoinBalance() < price) {
            count("hold", "insufficient");
            log.warn("event=charge_rejected reason=INSUFFICIENT_COIN playerId={} price={} coinBalance={} requestId={}",
                    wallet.getId(), price, wallet.getCoinBalance(), requestId());
            throw ApiV1Exception.detailed(ErrorCode.INSUFFICIENT_COIN,
                    "코인이 모자라 자동차를 만들 수 없습니다.",
                    "price", price, "coinBalance", wallet.getCoinBalance());
        }
    }

    /**
     * 작업의 이번 시도 비용을 차감한다. 무료 설정이면 아무것도 하지 않는다.
     *
     * @param wallet    잠근 지갑 (요청자 본인)
     * @param job       방금 만들었거나 사용자 재생성으로 다시 대기열에 넣은 작업 (id 가 있어야 한다)
     * @param operation 멱등성 키가 있는 접수 요청의 업무 작업. 재생성은 null.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<GenerationCharge> hold(GamePlayer wallet, GenerationJob job, BusinessOperation operation) {
        long price = price();
        if (price <= 0) {
            return Optional.empty();
        }
        requireAffordable(wallet);
        if (!wallet.debit(price)) {
            // requireAffordable 를 지났으니 여기 오면 잠금 없이 잔액을 읽었다는 뜻이다.
            throw ApiV1Exception.detailed(ErrorCode.INSUFFICIENT_COIN,
                    "코인이 모자라 자동차를 만들 수 없습니다.",
                    "price", price, "coinBalance", wallet.getCoinBalance());
        }

        CoinTransaction debit = coinTransactions.save(new CoinTransaction(wallet, -price,
                wallet.getCoinBalance(), CoinReasonType.VEHICLE_GENERATION, job.getId(), operation,
                CoinLegType.PRIMARY));
        GenerationCharge charge = new GenerationCharge(job, wallet, job.getUserRetryCount(), price,
                operation, debit);
        try {
            charges.saveAndFlush(charge);
        } catch (DataIntegrityViolationException e) {
            String message = String.valueOf(e.getMostSpecificCause().getMessage());
            if (message.contains("uq_generation_charge_held") || message.contains("uq_generation_charge_seq")) {
                // 같은 작업의 같은 시도가 이미 청구됐다. 두 번 빼지 않고 트랜잭션째 되돌린다.
                count("hold", "duplicate");
                log.warn("event=charge_duplicate jobId={} playerId={} chargeSeq={} requestId={}",
                        job.getId(), wallet.getId(), job.getUserRetryCount(), requestId());
                throw ApiV1Exception.detailed(ErrorCode.ASSET_BUSY,
                        "같은 생성 요청이 이미 처리됐습니다. 작업 상태를 다시 확인해 주세요.",
                        "jobId", job.getId());
            }
            throw e;
        }

        count("hold", "ok");
        log.info("event=charge_held chargeId={} jobId={} playerId={} chargeSeq={} amount={} balanceAfter={} requestId={}",
                charge.getId(), job.getId(), wallet.getId(), charge.getChargeSeq(), price,
                wallet.getCoinBalance(), requestId());
        return Optional.of(charge);
    }

    /**
     * 작업 종료에 맞춰 정산한다. 여러 번 불려도 한 번만 정산된다.
     *
     * <p>작업이 아직 진행 중이면(시스템 재시도로 QUEUED 에 돌아간 경우 포함) 아무것도 하지 않는다.
     * HELD 비용이 없으면(무료 작업이거나 이미 정산됨) 역시 아무것도 하지 않는다.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void settle(GenerationJob job) {
        JobStatus outcome = job.getStatus();
        if (!outcome.isTerminal()) {
            return;
        }
        // 1) 작업 행 잠금. 이미 잠갔다면 같은 트랜잭션이라 그대로 통과한다.
        jobs.findByIdForUpdate(job.getId());

        // 2) 생성 비용 잠금. 다른 트랜잭션이 먼저 정산했으면 여기서 빈 값이 나온다.
        Optional<GenerationCharge> held = charges.findHeldByJobIdForUpdate(job.getId());
        if (held.isEmpty()) {
            return;
        }
        GenerationCharge charge = held.get();
        Instant now = Instant.now();

        if (outcome == JobStatus.SUCCEEDED) {
            charge.capture(outcome, now);
            count("capture", "ok");
            log.info("event=charge_captured chargeId={} jobId={} playerId={} amount={} requestId={}",
                    charge.getId(), job.getId(), charge.getPlayer().getId(), charge.getAmount(), requestId());
            return;
        }

        // 3) 지갑 잠금 후 환불
        GamePlayer wallet = players.findByIdForUpdate(charge.getPlayer().getId())
                .orElseThrow(() -> new IllegalStateException("생성 비용의 지갑이 없다: " + charge.getId()));
        wallet.credit(charge.getAmount());
        CoinTransaction refund = coinTransactions.save(new CoinTransaction(wallet, charge.getAmount(),
                wallet.getCoinBalance(), CoinReasonType.REFUND, job.getId(), null, CoinLegType.PRIMARY));
        charge.refund(refund, outcome, now);
        charges.flush();

        count("refund", outcome.name().toLowerCase());
        log.info("event=charge_refunded chargeId={} jobId={} playerId={} amount={} jobStatus={} errorCode={} balanceAfter={} requestId={}",
                charge.getId(), job.getId(), wallet.getId(), charge.getAmount(), outcome,
                job.getErrorCode() == null ? "-" : job.getErrorCode(), wallet.getCoinBalance(), requestId());
    }

    private void count(String action, String outcome) {
        Counter.builder("generation.charge")
                .tag("action", action)
                .tag("outcome", outcome)
                .description("생성 비용 차감·확정·환불 횟수")
                .register(meters)
                .increment();
    }

    private static String requestId() {
        return RequestId.current() == null ? "-" : RequestId.current();
    }
}
