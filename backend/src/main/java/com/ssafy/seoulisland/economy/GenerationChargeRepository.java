package com.ssafy.seoulisland.economy;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import jakarta.persistence.LockModeType;

public interface GenerationChargeRepository extends JpaRepository<GenerationCharge, UUID> {

    /**
     * 정산 대상 잠금. 잠금 순서는 작업 -> 생성 비용 -> 지갑이다.
     *
     * <p>{@code uq_generation_charge_held} 로 최대 1건이다. 동시에 들어온 두 정산 중 뒤의 것은
     * 앞의 커밋을 기다린 뒤 이미 HELD 가 아닌 행을 보고 빈 결과를 받는다 — 두 번 정산되지 않는다.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from GenerationCharge c where c.generationJob.id = :jobId"
            + " and c.status = com.ssafy.seoulisland.economy.GenerationChargeStatus.HELD")
    Optional<GenerationCharge> findHeldByJobIdForUpdate(@Param("jobId") UUID jobId);

    /** 작업 상세에 보여 줄 가장 최근 시도의 비용. */
    Optional<GenerationCharge> findFirstByGenerationJobIdOrderByChargeSeqDesc(UUID generationJobId);
}
