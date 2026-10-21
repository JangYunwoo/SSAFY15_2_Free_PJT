-- V39 강원 아일랜드 777: 기존 원장·멱등 작업에 연결한다. 기존 마이그레이션은 수정하지 않는다.
CREATE TABLE casino_spins (
    id UUID PRIMARY KEY,
    player_id UUID NOT NULL REFERENCES players(id),
    business_operation_id UUID NOT NULL UNIQUE REFERENCES business_operations(id),
    reel_a SMALLINT NOT NULL CHECK (reel_a BETWEEN 0 AND 9),
    reel_b SMALLINT NOT NULL CHECK (reel_b BETWEEN 0 AND 9),
    reel_c SMALLINT NOT NULL CHECK (reel_c BETWEEN 0 AND 9),
    wager BIGINT NOT NULL CHECK (wager = 100),
    payout BIGINT NOT NULL CHECK (payout IN (0, 10000)),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_casino_spins_player_created ON casino_spins(player_id, created_at DESC);

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
    'QUEST_REWARD', 'GAME_REWARD', 'SHOP_PURCHASE', 'VEHICLE_SAVE', 'TAXI_FARE',
    'PROPERTY_BUY', 'PROPERTY_SELL', 'MARKET_BUY', 'MARKET_SELL', 'CREATOR_ROYALTY',
    'REFUND', 'ADMIN_ADJUSTMENT', 'MIGRATION_OPENING_BALANCE', 'VEHICLE_GENERATION',
    'LOTTERY_TICKET', 'LOTTERY_PRIZE', 'LOAN_DISBURSE', 'LOAN_REPAY', 'PROPERTY_INCOME',
    'CASINO_BET', 'CASINO_PRIZE'));

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_leg;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_leg CHECK (leg_type IN (
    'PRIMARY', 'BUYER_DEBIT', 'CREATOR_CREDIT', 'SELLER_CREDIT', 'PLATFORM_FEE',
    'LOAN_CREDIT', 'INCOME_CREDIT', 'PRIZE_CREDIT'));
