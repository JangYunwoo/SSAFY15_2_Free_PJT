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

    /** 하루 생성 요청 상한 확인 */
    long countByRequesterPlayerIdAndCreatedAtAfter(UUID requesterPlayerId, Instant since);

    /**
     * worker claim 용. 가장 오래된 QUEUED 한 건을 행 잠금으로 집고, 이미 잠긴 행은 건너뛴다.
     *
     * <p>반드시 쓰기 트랜잭션 안에서 호출해야 잠금이 유지된다.
     * {@code ix_generation_jobs_queued} 부분 인덱스를 탄다.
     */
    @Query(value = """
            SELECT * FROM generation_jobs
             WHERE status = 'QUEUED'
             ORDER BY created_at, id
             LIMIT 1
             FOR UPDATE SKIP LOCKED
            """, nativeQuery = true)
    Optional<GenerationJob> claimNextQueued();

    /** lease · heartbeat 만료 회수 스케줄러용 */
    List<GenerationJob> findByStatusInAndLeaseExpiresAtBefore(Collection<JobStatus> statuses, Instant cutoff);
}
