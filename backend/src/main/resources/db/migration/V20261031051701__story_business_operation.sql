-- story_business_operation
-- 2번작업 7단계: 4막 '나만의 사업을 운영하다'. 기존 수입 원장(income_events)을 업종별로 묶는 운영 계층이다.
--  * 업종: 수산 유통(FISHERY) · 농산 유통(AGRI) · 모터스포츠(MOTORSPORT) · 부동산 운영(REAL_ESTATE). 가격 · 정산은 서버 규칙(BusinessSector)만 정한다.
--  * 사업자 등록비를 내고 등록한다. 업종을 바꾸면 이전 사업은 CLOSED 로 남고(삭제 안 함), 정산 이력은 사업(id)별이라 합쳐지지 않는다.
--  * 주간 정산은 사업당 한국시간 주(월요일 시작)마다 한 번. 구간은 직전 정산(없으면 등록) 시각부터 정산 시각까지다.
--  * 적자여도 사업은 남고 다음 주에 다시 정산할 수 있다.

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD',
 'CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE',
 'FARM_SEED_BUY','FARM_CROP_SELL','FARM_EXPAND','FARM_FERTILIZER_BUY',
 'DESIGN_LICENSE_BUY','DESIGN_LICENSE_SELL','QA_REWARD','FISH_SALE','DRAWN_VEHICLE_SAVE','MAIN_STORY_REWARD',
 'NICKNAME_CHANGE','PROPERTY_MOVE','CASINO_CHIP_BUY','CASINO_CHIP_SELL','UPKEEP_PAYMENT',
 'BUSINESS_REGISTRATION','BUSINESS_SETTLEMENT'));

CREATE TABLE business_profiles (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id             UUID        NOT NULL REFERENCES players (id),
    sector                VARCHAR(16) NOT NULL,
    status                VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
    registration_fee      BIGINT      NOT NULL,
    registered_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at             TIMESTAMPTZ,
    business_operation_id UUID        NOT NULL REFERENCES business_operations (id),
    CONSTRAINT ck_business_sector CHECK (sector IN ('FISHERY', 'AGRI', 'MOTORSPORT', 'REAL_ESTATE')),
    CONSTRAINT ck_business_status CHECK (status IN ('ACTIVE', 'CLOSED')),
    CONSTRAINT ck_business_fee CHECK (registration_fee >= 0)
);
-- 한 사람에게 운영 중인 사업은 하나뿐이다.
CREATE UNIQUE INDEX uq_business_profile_active ON business_profiles (player_id) WHERE status = 'ACTIVE';
CREATE INDEX ix_business_profiles_player ON business_profiles (player_id, registered_at DESC);

-- 주간 정산 한 건. net_profit = revenue + bonus - operating_cost - penalty - tax.
-- coin_delta = 정산 때 지갑이 실제로 바뀐 값 (bonus - operating_cost - penalty - tax). revenue 는 이미 받은 판매 대금이라 다시 주지 않는다.
CREATE TABLE business_settlements (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id           UUID        NOT NULL REFERENCES business_profiles (id),
    player_id             UUID        NOT NULL REFERENCES players (id),
    sector                VARCHAR(16) NOT NULL,
    week_start            DATE        NOT NULL,
    period_start          TIMESTAMPTZ NOT NULL,
    period_end            TIMESTAMPTZ NOT NULL,
    sales_count           INTEGER     NOT NULL,
    contract_target       INTEGER     NOT NULL,
    contract_met          BOOLEAN     NOT NULL,
    inventory             INTEGER     NOT NULL DEFAULT 0,
    revenue               BIGINT      NOT NULL,
    bonus                 BIGINT      NOT NULL,
    operating_cost        BIGINT      NOT NULL,
    penalty               BIGINT      NOT NULL,
    tax                   BIGINT      NOT NULL,
    net_profit            BIGINT      NOT NULL,
    coin_delta            BIGINT      NOT NULL,
    balance_after         BIGINT      NOT NULL,
    business_operation_id UUID        NOT NULL REFERENCES business_operations (id),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_business_settlement_week UNIQUE (business_id, week_start),
    CONSTRAINT ck_business_settlement_amounts CHECK (revenue >= 0 AND bonus >= 0 AND operating_cost >= 0 AND penalty >= 0
        AND tax >= 0 AND sales_count >= 0 AND balance_after >= 0
        AND net_profit = revenue + bonus - operating_cost - penalty - tax
        AND coin_delta = bonus - operating_cost - penalty - tax)
);
CREATE INDEX ix_business_settlements_player ON business_settlements (player_id, created_at DESC);
