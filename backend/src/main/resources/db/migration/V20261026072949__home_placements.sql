-- home_placements
-- 배치형 단독주택 (2026-10-26 기획): 단독주택을 사면 원하는 빈 땅에 집을 놓는다 (한 사람당 한 채).
--  - 집 한 채 = 구매할 때 새로 만드는 필지 하나 (parcel_code 'HOMESITE-…', 등급 HOME · 바로 판매 중지 상태로 돌려 다시 팔리지 않음)
--    → 결제 · 소유 · 실내 공간 · 판매 · 압류 · 무료 택시는 기존 부동산 흐름 그대로 (FarmService 텃밭 필지와 같은 방식)
--  - 놓은 자리 · 방향(90° 단위) · 색은 이 표. 지금 서 있는 집만 남기고(판매 · 압류하면 지움), 차지 영역(간격 절반 포함)끼리 겹치지 못하게 막는다
--  - 규칙 · 칸 지도는 shared/home-sites.json · shared/home-buildable.json (프론트와 같은 파일)
CREATE TABLE home_placements (
    property_asset_id UUID PRIMARY KEY REFERENCES property_instances (owned_asset_id),
    x          DOUBLE PRECISION NOT NULL,
    z          DOUBLE PRECISION NOT NULL,
    rot        SMALLINT         NOT NULL,
    roof_color VARCHAR(16)      NOT NULL,
    wall_color VARCHAR(16)      NOT NULL,
    x0         DOUBLE PRECISION NOT NULL,
    z0         DOUBLE PRECISION NOT NULL,
    x1         DOUBLE PRECISION NOT NULL,
    z1         DOUBLE PRECISION NOT NULL,
    revision   BIGINT           NOT NULL DEFAULT 1,
    placed_at  TIMESTAMPTZ      NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ      NOT NULL DEFAULT now(),
    CONSTRAINT ck_home_rot CHECK (rot BETWEEN 0 AND 3),
    CONSTRAINT ck_home_area CHECK (x0 < x1 AND z0 < z1),
    CONSTRAINT ex_home_footprint EXCLUDE USING gist (box(point(x0, z0), point(x1, z1)) WITH &&)
);

-- 이사비 원장 사유
ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD',
 'CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE',
 'FARM_SEED_BUY','FARM_CROP_SELL','FARM_EXPAND',
 'DESIGN_LICENSE_BUY','DESIGN_LICENSE_SELL','QA_REWARD','FISH_SALE','PROPERTY_MOVE'));
