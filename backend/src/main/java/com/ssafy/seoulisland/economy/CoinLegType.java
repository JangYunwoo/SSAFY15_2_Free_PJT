package com.ssafy.seoulisland.economy;

/**
 * 한 업무 작업 안에서의 원장 다리(leg). V27 {@code ck_coin_transaction_leg} 와 값이 같아야 한다.
 *
 * <p>{@code (business_operation_id, leg_type, player_id)} 가 유일하므로 같은 작업에서
 * 같은 역할의 원장이 두 번 생기지 않는다.
 */
public enum CoinLegType {
    /** 단일 당사자 거래. */
    PRIMARY,
    BUYER_DEBIT,
    CREATOR_CREDIT,
    /** 생성 차량 소유권 판매 대금 (V20). 판매자가 제작자가 아닐 수 있다. */
    SELLER_CREDIT,
    PLATFORM_FEE,
    /** 주택담보대출금 (V24). 같은 작업의 집값 PRIMARY 와 같은 플레이어라 다리를 나눈다. */
    LOAN_CREDIT,
    /** 부동산 판매 작업 안의 미수령 수익 자동 정산 (V27). 같은 작업의 판매 대금 PRIMARY 와 다리를 나눈다. */
    INCOME_CREDIT,
    /** Minted title benefit, separate from the buyer-funded seller or creator payment. */
    DEVELOPMENT_BONUS
}
