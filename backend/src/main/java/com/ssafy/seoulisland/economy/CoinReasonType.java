package com.ssafy.seoulisland.economy;

/**
 * 코인 원장 사유. {@code ck_coin_transaction_reason} (V1, V19 에서 확장) 의 값과 맞춰야 한다.
 * V19 제약은 다른 브랜치(V18)의 VEHICLE_GENERATION 도 미리 허용한다.
 */
public enum CoinReasonType {
    QUEST_REWARD,
    GAME_REWARD,
    SHOP_PURCHASE,
    /** AI 자동차 결과 저장 비용. */
    VEHICLE_SAVE,
    TAXI_FARE,
    PROPERTY_BUY,
    PROPERTY_SELL,
    MARKET_BUY,
    MARKET_SELL,
    CREATOR_ROYALTY,
    REFUND,
    ADMIN_ADJUSTMENT,
    MIGRATION_OPENING_BALANCE,
    /** 서울섬 은행 로또 표 구매. */
    LOTTERY_TICKET,
    /** 로또 당첨금 (판매금 풀에서 나눔). */
    LOTTERY_PRIZE
}
