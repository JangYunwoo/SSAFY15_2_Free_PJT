package com.ssafy.seoulisland.property;

/**
 * 판매 견적의 기준 가격 (`app.property.sell-basis`, 환경 변수 `PROPERTY_SELL_BASIS`).
 *
 * <ul>
 *   <li>{@link #CURRENT} (기본 · 예전 동작): 지금 매물 값 {@code base_price}.</li>
 *   <li>{@link #MIN_PURCHASE}: {@code min(base_price, purchase_price)}. 매물 값이 오른 뒤 팔아도 산 값(넓히기 · 건축 포함)보다
 *       비싸게 받지 않는다 — 가격을 올리는 Flyway 가 기존 보유자에게 차익을 주지 않게 (11번 3장 #2).</li>
 * </ul>
 * 기본값은 사용자 결정(2026-11-01)으로 CURRENT 다. 운영에서 영향 계정 수를 확인한 뒤 사람이 MIN_PURCHASE 로 켠다.
 */
public enum SellBasis {
    CURRENT, MIN_PURCHASE;

    public long basis(long currentPrice, long purchasePrice) {
        return this == MIN_PURCHASE ? Math.min(currentPrice, purchasePrice) : currentPrice;
    }
}
