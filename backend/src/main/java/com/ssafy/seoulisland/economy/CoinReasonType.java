package com.ssafy.seoulisland.economy;

/** 코인 원장 사유. V1 {@code ck_coin_transaction_reason} 의 13개 값과 정확히 같아야 한다. */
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
    MIGRATION_OPENING_BALANCE
}
