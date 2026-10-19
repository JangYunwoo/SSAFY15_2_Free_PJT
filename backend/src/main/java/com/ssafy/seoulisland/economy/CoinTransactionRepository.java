package com.ssafy.seoulisland.economy;

import java.util.List;
import java.util.UUID;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CoinTransactionRepository extends JpaRepository<CoinTransaction, UUID> {

    /** 최근 원장부터. {@code ix_coin_transactions_player_created} 인덱스 순서와 같다. */
    List<CoinTransaction> findByPlayerIdOrderByCreatedAtDescIdDesc(UUID playerId, Pageable pageable);
}
