package com.ssafy.seoulisland.economy;

/** 코인 원장 사유. 최신 Flyway {@code ck_coin_transaction_reason} 값과 정확히 같아야 한다. */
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
    /** 동글서울 은행 로또 표 구매 (V22). */
    LOTTERY_TICKET,
    /** 로또 당첨금 (판매금 풀에서 나눔). */
    LOTTERY_PRIZE,
    /** 은행 대출금 지급 (V24). 주택담보는 같은 작업에서 바로 PROPERTY_BUY 로 나간다. */
    LOAN_DISBURSE,
    /** 대출 상환 — 이자 먼저, 그다음 원금 (V24). */
    LOAN_REPAY,
    /** 부동산 분당 순수익 수령 (V27). 판매·압류 때 미수령분 자동 정산도 같은 사유다. */
    PROPERTY_INCOME,
    /** 강원 카지노 777 게임 판돈과 당첨금 (V39). */
    CASINO_BET,
    CASINO_PRIZE,
    /** 차종 · 등급 성능 모델 구매 (V41). 계정 단위 소유, 보관 칸 안 씀. */
    VEHICLE_MODEL_PURCHASE,
    PROPERTY_BUILD,
    /** 텃밭 씨앗 구매 (V53). */
    FARM_SEED_BUY,
    /** 텃밭 작물 판매 (V53). */
    FARM_CROP_SELL,
    /** 텃밭 칸 늘리기 (V53). */
    FARM_EXPAND,
    /** 텃밭 비료 구매 (V20261029044842). */
    FARM_FERTILIZER_BUY,
    /** 차량 디자인 사용권 구매 · 판매 대금 (V57). 차 소유권 거래(MARKET_*)와 따로. */
    DESIGN_LICENSE_BUY,
    DESIGN_LICENSE_SELL,
    /** 베타 테스터 QA 신고 보상 — 기본 · 좋은 신고 추가 (V20261024151227). */
    QA_REWARD,
    /** 바다낚시로 잡은 생선을 노량진 수산시장 매입상에게 판매. */
    FISH_SALE,
    /** 그린 탈것 저장 비용 (지워도 환불 없음). */
    DRAWN_VEHICLE_SAVE,
    /** 메인 스토리의 일회성 생활 정착 지원금. */
    MAIN_STORY_REWARD,
    /** 회원이 마이페이지에서 닉네임을 바꿀 때 내는 비용. */
    NICKNAME_CHANGE,
    /** 배치형 단독주택 이사 · 색 바꾸기 (V20261026072949 · 원장 제약 V20261028012415). */
    PROPERTY_MOVE,
    /** Casino cashier: 100 nyang for one inventory chip, reversible at the same rate. */
    CASINO_CHIP_BUY,
    CASINO_CHIP_SELL,
    /** 집 · 차 주간 유지비 (2번작업 5단계, UpkeepService). 한국시간 주마다 한 번. */
    UPKEEP_PAYMENT,
    /** 4막 사업자 등록비 (2번작업 7단계, BusinessService). */
    BUSINESS_REGISTRATION,
    /** 4막 주간 사업 정산의 계약 보너스 · 운영비 · 위약금 · 세금 합계 (BusinessService). */
    BUSINESS_SETTLEMENT,
    /** 남산 숲속 카페 커피 (CafeService · V20261031052502). 사서 바로 마셔 가방에 남지 않음. */
    CAFE_PURCHASE,
    /** 물고기 도감 최초 등록 · 수집 단계 보상 (FishCollectionService · V20261031151537). 하루 생선 판매 한도 밖. */
    FISH_COLLECTION_REWARD,
    /** 낚싯배 출항권 (FishingBoatService · V20261031152854__boat_fishing). 20분 · 배 + 미끼 값. */
    FISHING_BOAT_FEE,
    /**
     * 시즌 · 이벤트 보상 — 레이싱 리그 단계 · 시즌, 레이스 컵, 게임 시즌 참가, 점검 종료 (13번 7장 · V20261101082535).
     * GAME_REWARD 하루 한도 밖, 시즌(28일) 합계 상한 ({@link SeasonRewards}).
     */
    SEASON_REWARD,
    /** 사업 v2 설비 투자 (BusinessService · V20261101094651__business_v2). Lv2 4,000 · Lv3 10,000. 순자산에 낸 값 그대로. */
    BUSINESS_INVESTMENT,
    /** 차 수리비 (13번 5장 · V20261101111834, vehicle/VehicleWear). 내구도 × 차 가격 비례, 주 상한. 플래그 VEHICLE_WEAR_ENABLED. */
    VEHICLE_REPAIR,
    /** 2대째부터 차 등록세 (13번 5장 · 정할 것 #7, 가격의 5%). 차 구매 작업 안 PLATFORM_FEE 다리. 플래그 VEHICLE_REGISTRATION_TAX_ENABLED. */
    VEHICLE_REGISTRATION,
    /** 사업 홍보 전단 인쇄 (13번 5장 · V20261101111834, BusinessService.printFlyer). 100냥 · 평판 +2 · 주 3번. */
    BUSINESS_PROMOTION,
    /** Development-title supplement to a marketplace payment; the original trade price stays conserved. */
    DEVELOPMENT_INCOME_BONUS
}
