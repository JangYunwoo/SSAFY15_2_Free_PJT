package com.ssafy.seoulisland.business;

import java.util.List;
import java.util.UUID;

/**
 * 사업장 자격 (13번 4-2 "매장 선택" · 11번과 맞출 것). 사업장 = 내 소유 부동산 중 가게 · 빈 토지 · 텃밭 동.
 * 판정 규칙은 부동산(11번)이 구현한다 — 13번은 이 인터페이스만 쓰고, 구현이 없으면 {@link StallOnlyBusinessSites}("노점만")가 쓰인다.
 *
 * <p>노점(사업장 없음)은 무료지만 주간 판매 상한이 {@link BusinessV2Rules#STALL_BPS}(50%)다.
 * 11번 구현은 {@code @Primary} 빈으로 등록하면 기본 구현을 대신한다.
 */
public interface BusinessSiteProvider {
    /**
     * @param propertyId 사업장으로 쓸 내 부동산 ({@code owned_assets.id})
     * @param label      화면 표시 이름
     * @param salesBps   주간 판매 상한 배율 (10,000 = 100%)
     */
    record Site(UUID propertyId, String label, int salesBps) {}

    /** 이 플레이어가 지금 사업장으로 고를 수 있는 부동산. 서버가 소유 · 용도를 확인한 것만 돌려준다. */
    List<Site> eligibleSites(UUID playerId);
}
