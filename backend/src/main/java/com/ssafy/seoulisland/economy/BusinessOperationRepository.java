package com.ssafy.seoulisland.economy;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface BusinessOperationRepository extends JpaRepository<BusinessOperation, UUID> {

    /** 멱등성 조회. {@code uq_business_operation_key} 로 최대 1건이다. */
    Optional<BusinessOperation> findByActorPlayerIdAndOperationTypeAndIdempotencyKey(
            UUID actorPlayerId, String operationType, String idempotencyKey);
}
