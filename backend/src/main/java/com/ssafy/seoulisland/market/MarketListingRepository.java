package com.ssafy.seoulisland.market;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import jakarta.persistence.LockModeType;

public interface MarketListingRepository extends JpaRepository<MarketListing, UUID> {

    /** 로그인하지 않은 사람이 보는 장터: 판매 중이고 심사를 통과한 것만. */
    @Query("""
            select l from MarketListing l
             where l.active = true and l.reviewStatus = :approved
             order by l.createdAt desc, l.id desc
            """)
    List<MarketListing> findOnSale(@Param("approved") ReviewStatus approved);

    /**
     * 로그인한 사람이 보는 장터: 판매 중인 것 + 내가 올린 것(상태 무관) + 내가 산 것.
     * 판매를 멈춘 작품도 내가 샀다면 계속 보여야 옷장·집에서 쓸 수 있다.
     */
    @Query("""
            select l from MarketListing l
             where (l.active = true and l.reviewStatus = :approved)
                or l.creatorPlayerId = :me
                or l.id in (select p.listingId from MarketPurchase p where p.buyerPlayerId = :me)
             order by l.createdAt desc, l.id desc
            """)
    List<MarketListing> findVisibleTo(@Param("me") UUID me, @Param("approved") ReviewStatus approved);

    /** 판매 중지와 구매가 겹치지 않게 작품 행을 잠근다. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select l from MarketListing l where l.id = :id")
    Optional<MarketListing> findByIdForUpdate(@Param("id") UUID id);

    /** 자동 심사: 기준 시각보다 먼저 올라온 대기 작품을 한꺼번에 통과시킨다. 바꾼 행 수를 돌려준다. */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            update MarketListing l
               set l.reviewStatus = :approved, l.reviewedAt = :now
             where l.reviewStatus = :pending and l.createdAt <= :cutoff
            """)
    int approvePendingBefore(@Param("cutoff") Instant cutoff, @Param("now") Instant now,
            @Param("pending") ReviewStatus pending, @Param("approved") ReviewStatus approved);
}
