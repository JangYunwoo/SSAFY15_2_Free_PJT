-- boat_fishing — 7번 작업 배낚시: 출항권(배 종류 · 목적지 구역 · 미끼), 진행 판 무효(VOID) + 미끼 되돌림
CREATE TABLE fishing_boat_trips (
    id UUID PRIMARY KEY,
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    boat_type VARCHAR(16) NOT NULL CHECK (boat_type IN ('SMALL_BOAT','FISHING_BOAT','OFFSHORE_BOAT')),
    access VARCHAR(16) NOT NULL CHECK (access IN ('COASTAL_BOAT','OFFSHORE_BOAT')),
    zone_code VARCHAR(24) NOT NULL,
    fee BIGINT NOT NULL CHECK (fee >= 0),
    bait_left INTEGER NOT NULL CHECK (bait_left >= 0),
    status VARCHAR(8) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ENDED','VOID')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ,
    end_reason VARCHAR(16)
);
-- 한 사람에 진행 중 출항권은 하나
CREATE UNIQUE INDEX ux_fishing_boat_trips_active ON fishing_boat_trips(player_id) WHERE status = 'ACTIVE';

ALTER TABLE sea_fish_catches
    ADD COLUMN trip_id UUID REFERENCES fishing_boat_trips(id),
    ADD COLUMN bait_refunded BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE sea_fish_catches DROP CONSTRAINT sea_fish_catches_status_check;
ALTER TABLE sea_fish_catches ADD CONSTRAINT sea_fish_catches_status_check CHECK (status IN ('CASTING','OWNED','SOLD','VOID'));
ALTER TABLE sea_fish_catches DROP CONSTRAINT ck_sea_fish_lifecycle;
ALTER TABLE sea_fish_catches ADD CONSTRAINT ck_sea_fish_lifecycle CHECK (
    (status IN ('CASTING','VOID') AND caught_at IS NULL AND sold_at IS NULL AND sold_price IS NULL) OR
    (status = 'OWNED' AND caught_at IS NOT NULL AND sold_at IS NULL AND sold_price IS NULL) OR
    (status = 'SOLD' AND caught_at IS NOT NULL AND sold_at IS NOT NULL AND sold_price IS NOT NULL)
);

INSERT INTO fishing_flags(code,enabled) VALUES ('BOAT_FISHING', true);

-- 낚싯배 출항권: 사유 FISHING_BOAT_FEE
ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD',
 'CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE',
 'FARM_SEED_BUY','FARM_CROP_SELL','FARM_EXPAND','FARM_FERTILIZER_BUY',
 'DESIGN_LICENSE_BUY','DESIGN_LICENSE_SELL','QA_REWARD','FISH_SALE','DRAWN_VEHICLE_SAVE','MAIN_STORY_REWARD',
 'NICKNAME_CHANGE','PROPERTY_MOVE','CASINO_CHIP_BUY','CASINO_CHIP_SELL','UPKEEP_PAYMENT',
 'BUSINESS_REGISTRATION','BUSINESS_SETTLEMENT','CAFE_PURCHASE','FISH_COLLECTION_REWARD','FISHING_BOAT_FEE'));
