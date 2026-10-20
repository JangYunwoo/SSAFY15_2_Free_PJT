package com.ssafy.seoulisland.economy;

/** 코인 원장 사유. V22 {@code ck_coin_transaction_reason} 의 16개 값과 정확히 같아야 한다. */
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
    /** AI 자동차 생성 요청 비용 (V19). 실패·취소면 같은 금액의 REFUND 가 뒤따른다. */
    VEHICLE_GENERATION,
    /** 서울섬 은행 로또 표 구매 (V22). */
    LOTTERY_TICKET,
    /** 로또 당첨금 (판매금 풀에서 나눔). */
    LOTTERY_PRIZE
}
