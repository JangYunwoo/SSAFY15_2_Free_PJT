package com.ssafy.seoulisland.market;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MarketPurchaseRepository extends JpaRepository<MarketPurchase, UUID> {

    boolean existsByListingIdAndBuyerPlayerId(UUID listingId, UUID buyerPlayerId);

    long countByListingId(UUID listingId);

    /** 내가 산 작품 id. 목록의 {@code owned} 표시용. */
    @Query("select p.listingId from MarketPurchase p where p.buyerPlayerId = :buyer")
    List<UUID> findListingIdsByBuyer(@Param("buyer") UUID buyer);

    /** 작품별 판매 수를 한 번에 센다. 행마다 세면 목록 길이만큼 쿼리가 나간다. 행 = {@code [listingId, count]}. */
    @Query("""
            select p.listingId, count(p) from MarketPurchase p
             where p.listingId in :ids
             group by p.listingId
            """)
    List<Object[]> countByListingIds(@Param("ids") Collection<UUID> ids);

    /**
     * 내 작품이 팔린 내역, 최근 것부터. 행 = {@code [MarketPurchase, 작품 이름, 종류, 구매자 닉네임]}.
     * 구매자가 탈퇴해 행이 없어지면 구매 행도 같이 지워지므로(ON DELETE CASCADE) 안쪽 조인으로 충분하다.
     */
    @Query("""
            select p, l.name, l.kind, b.nickname
              from MarketPurchase p
              join MarketListing l on l.id = p.listingId
              join GamePlayer b on b.id = p.buyerPlayerId
             where l.creatorPlayerId = :creator
             order by p.createdAt desc, p.id desc
            """)
    List<Object[]> findSalesOf(@Param("creator") UUID creator);
}
