-- fish_collection — 7번 작업 물고기 도감: 계정 + 어종 한 줄, 보상은 (계정, 보상 코드) 로 한 번만
CREATE TABLE fish_collection (
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    species_code VARCHAR(32) NOT NULL REFERENCES fish_species(code),
    first_caught_at TIMESTAMPTZ NOT NULL,
    first_catch_id UUID NOT NULL,
    first_zone VARCHAR(24),
    first_access VARCHAR(16),
    catch_count INTEGER NOT NULL DEFAULT 1 CHECK (catch_count >= 1),
    best_cm SMALLINT NOT NULL CHECK (best_cm > 0),
    best_size_class VARCHAR(8),
    last_caught_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (player_id, species_code)
);
CREATE INDEX ix_fish_collection_species_best ON fish_collection(species_code, best_cm DESC);

-- 최초 등록(first:<code>) · 수집 단계(dex:<n>) · 구역 완성(zone:<code>) 보상. 같은 보상 두 번 = 유일 키로 막음
CREATE TABLE fish_collection_rewards (
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    reward_code VARCHAR(48) NOT NULL,
    coins BIGINT NOT NULL DEFAULT 0 CHECK (coins >= 0),
    xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
    title_code VARCHAR(80),
    granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, reward_code)
);

INSERT INTO fishing_flags(code,enabled) VALUES ('FISH_COLLECTION', true);

-- 도감 최초 등록 보상: 하루 생선 판매 한도 밖, 사유 FISH_COLLECTION_REWARD
ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD',
 'CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE',
 'FARM_SEED_BUY','FARM_CROP_SELL','FARM_EXPAND','FARM_FERTILIZER_BUY',
 'DESIGN_LICENSE_BUY','DESIGN_LICENSE_SELL','QA_REWARD','FISH_SALE','DRAWN_VEHICLE_SAVE','MAIN_STORY_REWARD',
 'NICKNAME_CHANGE','PROPERTY_MOVE','CASINO_CHIP_BUY','CASINO_CHIP_SELL','UPKEEP_PAYMENT',
 'BUSINESS_REGISTRATION','BUSINESS_SETTLEMENT','CAFE_PURCHASE','FISH_COLLECTION_REWARD'));
