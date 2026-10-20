package com.ssafy.seoulisland.generation;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.repository.query.Param;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.Query;

/** 생성 작업 저장소 */
public interface GenerationJobRepository extends JpaRepository<GenerationJob, UUID> {

    /**
     * 저장(결제) 트랜잭션의 첫 잠금. 잠금 순서는 작업 -> artifact -> 지갑이다
     * (docs/mvp.md:865). 순서를 지켜야 서로 다른 요청이 교착하지 않는다.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select j from GenerationJob j where j.id = :id")
    Optional<GenerationJob> findByIdForUpdate(@Param("id") UUID id);

    /** 본인 작업만 집는다 */
    Optional<GenerationJob> findByIdAndRequesterPlayerId(UUID id, UUID requesterPlayerId);

    /** 동시 실행 제한 확인 (docs/mvp.md:454) */
    long countByRequesterPlayerIdAndStatusIn(UUID requesterPlayerId, Collection<JobStatus> statuses);

    /** 진행 중 작업 복구용. 진행 중 작업은 1인 1건이지만(uq_generation_job_active_requester) 최신 1건만 본다. */
    Optional<GenerationJob> findFirstByRequesterPlayerIdAndStatusInOrderByCreatedAtDesc(
            UUID requesterPlayerId, Collection<JobStatus> statuses);

    /**
     * 가장 최근에 끝난 작업 1건 (복구용).
     *
     * <p>사용자 재시도는 같은 행을 다시 돌리므로 created_at 이 아니라 finished_at 순으로 본다.
     */
    Optional<GenerationJob> findFirstByRequesterPlayerIdAndFinishedAtIsNotNullOrderByFinishedAtDescIdDesc(
            UUID requesterPlayerId);

    /** 하루 생성 요청 상한 확인 */
    long countByRequesterPlayerIdAndCreatedAtAfter(UUID requesterPlayerId, Instant since);

    /**
     * worker claim 용. 가장 오래된 QUEUED 한 건을 행 잠금으로 집고, 이미 잠긴 행은 건너뛴다.
     *
     * <p>반드시 쓰기 트랜잭션 안에서 호출해야 잠금이 유지된다.
     * {@code ix_generation_jobs_queued} 부분 인덱스를 탄다.
     *
     * <p>시스템 재시도로 돌아온 작업은 {@code next_attempt_at} 이 지나야 집는다 (V13 backoff).
     */
    @Query(value = """
            SELECT * FROM generation_jobs
             WHERE status = 'QUEUED'
               AND (next_attempt_at IS NULL OR next_attempt_at <= :now)
             ORDER BY created_at, id
             LIMIT 1
             FOR UPDATE SKIP LOCKED
            """, nativeQuery = true)
    Optional<GenerationJob> claimNextQueued(@Param("now") Instant now);

    /** lease · heartbeat 만료 회수 스케줄러용 */
    List<GenerationJob> findByStatusInAndLeaseExpiresAtBefore(Collection<JobStatus> statuses, Instant cutoff);
}
