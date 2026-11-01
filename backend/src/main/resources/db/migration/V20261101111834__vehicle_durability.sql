-- vehicle_durability
-- 13번 5장 · 10장 #9 (feat/econ-sinks): 차 내구도 · 수리비 · 2대째 등록세.
-- 규칙은 플래그 VEHICLE_WEAR_ENABLED · VEHICLE_REGISTRATION_TAX_ENABLED (기본 꺼짐, 고나현 합의 후 켜기).
-- 표만 만들어 두고, 꺼져 있으면 행이 생기지 않는다.

-- 차 한 대(owned_assets VEHICLE)의 내구도. 행이 없으면 100%.
CREATE TABLE vehicle_durability (
    owned_asset_id   uuid PRIMARY KEY REFERENCES owned_assets(id) ON DELETE CASCADE,
    durability       smallint    NOT NULL DEFAULT 100,
    races_since_wear integer     NOT NULL DEFAULT 0,
    updated_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_vehicle_durability_range CHECK (durability BETWEEN 0 AND 100),
    CONSTRAINT ck_vehicle_durability_races CHECK (races_since_wear >= 0)
);

-- 판 끝 마모 기록: 같은 판(race_key)은 한 사람에게 한 번만 센다 (결과 재전송 · 재시도 멱등)
CREATE TABLE vehicle_wear_events (
    player_id      uuid         NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    race_key       varchar(120) NOT NULL,
    owned_asset_id uuid         REFERENCES owned_assets(id) ON DELETE SET NULL,
    created_at     timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, race_key)
);

-- 새 원장 사유 VEHICLE_REPAIR · VEHICLE_REGISTRATION · BUSINESS_PROMOTION (홍보 전단 인쇄, 사업 v2).
-- 직전 정의 V20261101094651__business_v2.sql 를 그대로 옮기고 두 사유만 더한다.
ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD',
 'CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE',
 'FARM_SEED_BUY','FARM_CROP_SELL','FARM_EXPAND','FARM_FERTILIZER_BUY',
 'DESIGN_LICENSE_BUY','DESIGN_LICENSE_SELL','QA_REWARD','FISH_SALE','DRAWN_VEHICLE_SAVE','MAIN_STORY_REWARD',
 'NICKNAME_CHANGE','PROPERTY_MOVE','CASINO_CHIP_BUY','CASINO_CHIP_SELL','UPKEEP_PAYMENT',
 'BUSINESS_REGISTRATION','BUSINESS_SETTLEMENT','CAFE_PURCHASE','FISH_COLLECTION_REWARD','FISHING_BOAT_FEE',
 'SEASON_REWARD','BUSINESS_INVESTMENT','VEHICLE_REPAIR','VEHICLE_REGISTRATION','BUSINESS_PROMOTION'));
