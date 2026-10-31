package com.ssafy.seoulisland.customization;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 사진 분석 작업 timeout 회수 (docs/api/vehicle-customization-api.md §6.5).
 *
 * <p>QUEUED 로 15분 넘게 기다린 작업, 진행 중인데 lease(120초)가 끊긴 작업을 TIMEOUT 으로 끝낸다
 * ({@code JOB_TIMEOUT}, attempt 상한 안이면 retryable). GLB 생성과 달리 자동 재큐하지 않는다 — 사용자가
 * retry 로 다시 넣는다. preset·장착·재화는 건드리지 않는다.
 *
 * <p>{@code FOR UPDATE SKIP LOCKED} 로 집으므로 worker 가 지금 보고 중인 행은 건너뛰고 다음 회차에 본다.
 */
@Component
public class VehicleImageJobRecovery {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    private static final Logger log = LoggerFactory.getLogger(VehicleImageJobRecovery.class);

    static final int BATCH = 100;
    static final String TIMEOUT_MESSAGE = "분석 시간이 너무 오래 걸렸어요. 다시 시도해 주세요.";

    private final JdbcClient db;
    private final CustomizationContract contract;

    public VehicleImageJobRecovery(JdbcClient db, CustomizationContract contract) {
        this.db = db;
        this.contract = contract;
    }

    /** 스케줄러 진입점. 테스트는 {@link #reclaim(Instant)} 를 직접 부른다. */
    @Scheduled(fixedDelayString = "${app.vehicle-customization.recovery-interval-ms:15000}")
    @Transactional
    public void recoverTimedOut() {
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "vehicle-image-recovery", this::recoverTimedOutNow);
    }

    void recoverTimedOutNow() {
        reclaim(Instant.now());
    }

    /** TIMEOUT 으로 바꾼 작업 수. */
    @Transactional
    public int reclaim(Instant now) {
        Instant queuedBefore = now.minus(Duration.ofSeconds(contract.analysisJob().path("queuedTimeoutSeconds").asLong()));
        List<UUID> timedOut = db.sql("""
                UPDATE vehicle_image_jobs
                   SET status = 'TIMEOUT', error_code = 'JOB_TIMEOUT', error_message = ?, error_reason = NULL,
                       retryable = (attempt < ?),
                       leased_by = NULL, lease_token_hash = NULL, lease_expires_at = NULL,
                       finished_at = ?, updated_at = ?
                 WHERE id IN (
                        SELECT id FROM vehicle_image_jobs
                         WHERE (status = 'QUEUED' AND queued_at < ?)
                            OR (status IN ('ANALYZING', 'REMOVING_BACKGROUND', 'EXTRACTING_STYLE', 'GENERATING')
                                AND lease_expires_at < ?)
                         ORDER BY id
                         LIMIT ?
                         FOR UPDATE SKIP LOCKED)
                RETURNING id
                """).params(TIMEOUT_MESSAGE, contract.maxAttempts(), CustomizationStore.utc(now),
                        CustomizationStore.utc(now), CustomizationStore.utc(queuedBefore), CustomizationStore.utc(now),
                        BATCH)
                .query(UUID.class).list();
        if (!timedOut.isEmpty()) {
            log.warn("event=vehicle_image_job_timeout count={}", timedOut.size());
        }
        return timedOut.size();
    }
}
