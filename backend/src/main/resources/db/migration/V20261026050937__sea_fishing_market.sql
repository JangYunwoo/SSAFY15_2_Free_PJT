-- 바다낚시: 서버가 한 번의 캐스팅과 어획물을 계정별 개체로 기록한다.
CREATE TABLE fish_species (
    code VARCHAR(32) PRIMARY KEY,
    name VARCHAR(40) NOT NULL,
    min_cm SMALLINT NOT NULL,
    max_cm SMALLINT NOT NULL,
    base_price BIGINT NOT NULL,
    cm_divisor NUMERIC(6,2) NOT NULL,
    catch_weight INTEGER NOT NULL,
    difficulty NUMERIC(4,2) NOT NULL,
    color CHAR(7) NOT NULL,
    CONSTRAINT ck_fish_species_size CHECK (min_cm > 0 AND max_cm >= min_cm),
    CONSTRAINT ck_fish_species_price CHECK (base_price >= 0 AND cm_divisor > 0),
    CONSTRAINT ck_fish_species_weight CHECK (catch_weight > 0),
    CONSTRAINT ck_fish_species_difficulty CHECK (difficulty BETWEEN 0 AND 1)
);

INSERT INTO fish_species(code,name,min_cm,max_cm,base_price,cm_divisor,catch_weight,difficulty,color) VALUES
 ('MINNOW','송사리',5,9,5,0.50,40,0.12,'#a9c9d7'),
 ('ANCHOVY','멸치',8,15,10,0.50,25,0.18,'#b6c9d6'),
 ('JACK_MACKEREL','전갱이',18,30,20,0.50,16,0.32,'#9baab0'),
 ('MACKEREL','고등어',25,45,30,0.40,10,0.48,'#4a7aa8'),
 ('ROCKFISH','우럭',20,40,60,0.25,6,0.64,'#746d62'),
 ('SEA_BREAM','참돔',30,60,80,0.20,3,0.78,'#d67768');

CREATE TABLE sea_fish_catches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players(id),
    species_code VARCHAR(32) NOT NULL REFERENCES fish_species(code),
    length_cm SMALLINT NOT NULL CHECK (length_cm > 0),
    status VARCHAR(12) NOT NULL DEFAULT 'CASTING' CHECK (status IN ('CASTING','OWNED','SOLD')),
    cast_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    caught_at TIMESTAMPTZ,
    sold_at TIMESTAMPTZ,
    sold_price BIGINT CHECK (sold_price > 0),
    CONSTRAINT ck_sea_fish_lifecycle CHECK (
        (status = 'CASTING' AND caught_at IS NULL AND sold_at IS NULL AND sold_price IS NULL) OR
        (status = 'OWNED' AND caught_at IS NOT NULL AND sold_at IS NULL AND sold_price IS NULL) OR
        (status = 'SOLD' AND caught_at IS NOT NULL AND sold_at IS NOT NULL AND sold_price IS NOT NULL)
    )
);
CREATE INDEX ix_sea_fish_player_status ON sea_fish_catches(player_id,status,caught_at DESC);
CREATE INDEX ix_sea_fish_player_cast ON sea_fish_catches(player_id,cast_at DESC);

-- 매각은 기존 벨 원장에 사유를 남기되 기존 허용 사유를 유지한다.
ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD',
 'CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE',
 'FARM_SEED_BUY','FARM_CROP_SELL','FARM_EXPAND',
 'DESIGN_LICENSE_BUY','DESIGN_LICENSE_SELL','QA_REWARD','FISH_SALE'));
