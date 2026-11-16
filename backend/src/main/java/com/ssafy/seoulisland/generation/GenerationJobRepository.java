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

    /**
     * 상태 조회(폴링)용. 템플릿을 함께 읽어 조회 한 번에 지연 로딩이 따로 나가지 않게 한다.
     * 폴링은 사용자 수 x 초당 횟수로 곱해지므로 쿼리 한 개도 크게 늘어난다.
     */
    @Query("select j from GenerationJob j join fetch j.vehicleTemplate"
            + " where j.id = :id and j.requesterPlayer.id = :playerId")
    Optional<GenerationJob> findOwnForView(@Param("id") UUID id, @Param("playerId") UUID playerId);

    /** 동시 실행 제한 확인 (docs/mvp.md:454) */
    long countByRequesterPlayerIdAndStatusIn(UUID requesterPlayerId, Collection<JobStatus> statuses);

    /** 종류별 동시 실행 제한 (운영자 미리 만들기 작업은 사용자 차량 한도에 섞지 않는다) */
    long countByRequesterPlayerIdAndJobTypeAndStatusIn(UUID requesterPlayerId, JobType jobType,
            Collection<JobStatus> statuses);

    /** 종류별 진행 중 작업 (사용자 차고 복구) */
    Optional<GenerationJob> findFirstByRequesterPlayerIdAndJobTypeAndStatusInOrderByCreatedAtDesc(
            UUID requesterPlayerId, JobType jobType, Collection<JobStatus> statuses);

    /** 종류별 가장 최근에 끝난 작업 (사용자 차고 복구) */
    Optional<GenerationJob> findFirstByRequesterPlayerIdAndJobTypeAndFinishedAtIsNotNullOrderByFinishedAtDescIdDesc(
            UUID requesterPlayerId, JobType jobType);

    /** 종류별 하루 생성 요청 수 */
    long countByRequesterPlayerIdAndJobTypeAndCreatedAtAfter(UUID requesterPlayerId, JobType jobType, Instant since);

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

    /** 대기열 길이 (backpressure). {@code ix_generation_jobs_queued} 부분 인덱스만 읽는다. */
    long countByStatus(JobStatus status);

    /**
     * GPU 대기열 길이 (backpressure). 사진 분석(PHOTO_STYLE_ANALYSIS)은 GPU 를 쓰지 않는 다른 worker 경로라 빼고 센다.
     */
    @Query(value = "SELECT count(*) FROM generation_jobs WHERE status = 'QUEUED' AND job_type <> 'PHOTO_STYLE_ANALYSIS'",
            nativeQuery = true)
    long countQueuedForGpu();

    /**
     * worker claim 용. 가장 오래된 QUEUED 한 건을 행 잠금으로 집고, 이미 잠긴 행은 건너뛴다.
     *
     * <p>반드시 쓰기 트랜잭션 안에서 호출해야 잠금이 유지된다.
     * {@code ix_generation_jobs_queued} 부분 인덱스를 탄다.
     *
     * <p>시스템 재시도로 돌아온 작업은 {@code next_attempt_at} 이 지나야 집는다 (V13 backoff).
     *
     * <p>운영자 미리 만들기(물고기)는 사용자 작업 뒤에 집는다. 35종을 한꺼번에 줄 세워도 사용자가 기다리지 않게.
     */
    @Query(value = """
            SELECT * FROM generation_jobs
             WHERE status = 'QUEUED'
               AND (next_attempt_at IS NULL OR next_attempt_at <= :now)
               AND job_type <> 'PHOTO_STYLE_ANALYSIS'
             ORDER BY (job_type = 'IMAGE_TO_FISH'), created_at, id
             LIMIT 1
             FOR UPDATE SKIP LOCKED
            """, nativeQuery = true)
    Optional<GenerationJob> claimNextQueued(@Param("now") Instant now);

    @Query(value="""
            SELECT * FROM generation_jobs WHERE status='QUEUED'
            AND (next_attempt_at IS NULL OR next_attempt_at <= :now)
            AND job_type <> 'PHOTO_STYLE_ANALYSIS'
            AND (job_type <> 'IMAGE_TO_VEHICLE' OR generation_mode IN (:modes))
            ORDER BY (job_type = 'IMAGE_TO_FISH'),created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
            """,nativeQuery=true)
    Optional<GenerationJob> claimNextQueuedForModes(@Param("now") Instant now,@Param("modes") List<String> modes);

    /** 서버가 맡은 작업(1116 그림 모드 미리 만든 차) 중 기다린 시간이 지난 것 (하나씩 잠그고 다시 확인한다) */
    @Query(value="""
            SELECT j.id FROM generation_jobs j WHERE j.leased_by=:worker
              AND j.status IN ('PREPROCESSING','GENERATING','STYLING','OPTIMIZING','VALIDATING')
              AND j.started_at<=:dueBefore
            ORDER BY j.started_at,j.id LIMIT :batch
            """,nativeQuery=true)
    List<UUID> findServerJobsDue(@Param("worker") String worker,@Param("dueBefore") Instant dueBefore,@Param("batch") int batch);

    @Query(value="""
            SELECT j.* FROM generation_jobs j WHERE j.status='QUEUED'
              AND j.job_type='IMAGE_TO_VEHICLE' AND j.admission_protocol_version=:protocol
              AND COALESCE(j.heartbeat_at,j.created_at)<:queuedBefore
              AND (j.next_attempt_at IS NULL OR j.next_attempt_at<=:now)
              AND NOT EXISTS(SELECT 1 FROM vehicle_worker_capabilities w
                WHERE w.protocol_version=:protocol AND w.last_seen_at>:readyAfter
                  AND w.ready_modes @> jsonb_build_array(j.generation_mode))
            ORDER BY j.created_at,j.id LIMIT :batch FOR UPDATE OF j SKIP LOCKED
            """,nativeQuery=true)
    List<GenerationJob> lockUnavailableQueued(@Param("protocol")int protocol,@Param("queuedBefore")Instant before,
        @Param("readyAfter")Instant readyAfter,@Param("now")Instant now,@Param("batch")int batch);

    /**
     * lease 만료 회수 스케줄러용. 만료된 실행 중 작업을 행 잠금으로 집고, 잠긴 행은 건너뛴다.
     *
     * <p>worker 가 지금 complete·fail·heartbeat 로 잡고 있는 행은 잠겨 있으므로 이번 회차에서
     * 빠진다. 잠금 없이 읽으면 worker 의 완료 보고가 커밋되는 사이에 회수가 끼어들어
     * SUCCEEDED 를 QUEUED 로 덮어쓰고 같은 작업이 두 번 생성된다.
     * {@code ix_generation_jobs_lease_expiry} 부분 인덱스를 탄다.
     */
    @Query(value = """
            SELECT * FROM generation_jobs
             WHERE status IN ('PREPROCESSING', 'GENERATING', 'STYLING', 'OPTIMIZING', 'VALIDATING')
               AND lease_expires_at < :cutoff
               AND job_type <> 'PHOTO_STYLE_ANALYSIS'
             ORDER BY lease_expires_at
             LIMIT :limit
             FOR UPDATE SKIP LOCKED
            """, nativeQuery = true)
    List<GenerationJob> lockExpiredLeases(@Param("cutoff") Instant cutoff, @Param("limit") int limit);
}
