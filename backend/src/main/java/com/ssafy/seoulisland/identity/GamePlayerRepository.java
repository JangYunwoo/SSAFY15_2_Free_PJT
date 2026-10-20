package com.ssafy.seoulisland.identity;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import jakarta.persistence.LockModeType;

public interface GamePlayerRepository extends JpaRepository<GamePlayer, UUID> {

    Optional<GamePlayer> findByAccountId(UUID accountId);

    boolean existsByNickname(String nickname);

    /** 코인 차감 경로 전용. 같은 플레이어의 동시 결제를 행 잠금으로 직렬화한다. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from GamePlayer p where p.id = :id")
    Optional<GamePlayer> findByIdForUpdate(@Param("id") UUID id);
}
