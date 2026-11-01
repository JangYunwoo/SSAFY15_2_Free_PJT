-- business_v2
-- 13번 4-2 · 4-3 사업 운영 v2 (BUSINESS_V2_ENABLED): 사업장 · 설비 · 납품 재고 · 판매 · 활동 미션 · 평판 · 주간 수익 상한.
-- 꺼지면 지금 규칙 그대로다 (새 칸 기본값 = 예전 행과 같은 의미). 이미 정산된 행은 바꾸지 않는다.

-- 사업 프로필: 사업장(null = 노점) · 설비 단계 1~3 · 평판 0~100 (시작 30) · 설비 투자 누적 (순자산 = 등록비 + 투자, 시세로 부풀리지 않음)
ALTER TABLE business_profiles
    ADD COLUMN site_property_id UUID,
    ADD COLUMN equipment_level  SMALLINT NOT NULL DEFAULT 1,
    ADD COLUMN reputation       SMALLINT NOT NULL DEFAULT 30,
    ADD COLUMN investment_total BIGINT   NOT NULL DEFAULT 0,
    ADD CONSTRAINT ck_business_equipment CHECK (equipment_level BETWEEN 1 AND 3),
    ADD CONSTRAINT ck_business_reputation CHECK (reputation BETWEEN 0 AND 100),
    ADD CONSTRAINT ck_business_investment CHECK (investment_total >= 0);

-- 정산 행: v2 판매 · 차익 · 포장비 · 수익 상한으로 깎은 금액. 예전 행은 모두 0 이라 예전 식과 같다.
--   coin_delta = 재고 판매 원가 + 보너스 + 차익 − 운영비 − 포장비 − 위약금 − 세금 − 상한 삭감
--   net_profit = 지갑 증감에서 재고 원가(내 생산물 값)를 뺀 것 (+ GROSS 면 이미 받은 매출)
ALTER TABLE business_settlements
    ADD COLUMN stock_sold       INTEGER  NOT NULL DEFAULT 0,
    ADD COLUMN stock_value      BIGINT   NOT NULL DEFAULT 0,
    ADD COLUMN markup           BIGINT   NOT NULL DEFAULT 0,
    ADD COLUMN packaging_cost   BIGINT   NOT NULL DEFAULT 0,
    ADD COLUMN profit_cap_cut   BIGINT   NOT NULL DEFAULT 0,
    ADD COLUMN sales_cap        INTEGER  NOT NULL DEFAULT 0,
    ADD COLUMN reputation_after SMALLINT,
    ADD COLUMN v2               BOOLEAN  NOT NULL DEFAULT false;

ALTER TABLE business_settlements DROP CONSTRAINT ck_business_settlement_amounts;
ALTER TABLE business_settlements ADD CONSTRAINT ck_business_settlement_amounts CHECK (
    revenue >= 0 AND bonus >= 0 AND operating_cost >= 0 AND penalty >= 0 AND tax >= 0 AND sales_count >= 0 AND balance_after >= 0
    AND stock_sold >= 0 AND stock_value >= 0 AND markup >= 0 AND packaging_cost >= 0 AND profit_cap_cut >= 0 AND sales_cap >= 0
    AND tax_basis IN ('GROSS', 'MADE')
    AND coin_delta = stock_value + bonus + markup - operating_cost - packaging_cost - penalty - tax - profit_cap_cut
    AND net_profit = CASE tax_basis WHEN 'MADE' THEN coin_delta - stock_value ELSE revenue + coin_delta - stock_value END
);

-- 납품 재고 (4-2 재고): 내가 잡은 생선 · 수확한 작물만. 납품 때 돈을 받지 않고 주간 정산 때 서버가 판다.
-- 생선은 한 마리 = 한 행(source_id = sea_fish_catches.id, 유일), 작물은 납품 한 번 = 한 행.
CREATE TABLE business_stock (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id           UUID        NOT NULL REFERENCES business_profiles (id),
    player_id             UUID        NOT NULL REFERENCES players (id),
    item_code             VARCHAR(64) NOT NULL,
    source_id             UUID,
    qty                   INTEGER     NOT NULL,
    sold_qty              INTEGER     NOT NULL DEFAULT 0,
    discarded_qty         INTEGER     NOT NULL DEFAULT 0,
    unit_value            BIGINT      NOT NULL,
    delivered_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    business_operation_id UUID        NOT NULL REFERENCES business_operations (id),
    CONSTRAINT ck_business_stock_qty CHECK (qty > 0 AND sold_qty >= 0 AND discarded_qty >= 0 AND sold_qty + discarded_qty <= qty),
    CONSTRAINT ck_business_stock_value CHECK (unit_value >= 0)
);
CREATE UNIQUE INDEX uq_business_stock_source ON business_stock (source_id) WHERE source_id IS NOT NULL;
CREATE INDEX ix_business_stock_business ON business_stock (business_id, delivered_at);

-- 납품한 생선: 가방(OWNED)에서 빠지고 사업 창고(BUSINESS)로. 판매 · 납품은 같은 OWNED 행 하나를 두고 겨뤄 한쪽만 된다.
ALTER TABLE sea_fish_catches DROP CONSTRAINT sea_fish_catches_status_check;
ALTER TABLE sea_fish_catches ADD CONSTRAINT sea_fish_catches_status_check CHECK (status IN ('CASTING','OWNED','SOLD','VOID','BUSINESS'));
ALTER TABLE sea_fish_catches DROP CONSTRAINT ck_sea_fish_lifecycle;
ALTER TABLE sea_fish_catches ADD CONSTRAINT ck_sea_fish_lifecycle CHECK (
    (status IN ('CASTING','VOID') AND caught_at IS NULL AND sold_at IS NULL AND sold_price IS NULL) OR
    (status IN ('OWNED','BUSINESS') AND caught_at IS NOT NULL AND sold_at IS NULL AND sold_price IS NULL) OR
    (status = 'SOLD' AND caught_at IS NOT NULL AND sold_at IS NOT NULL AND sold_price IS NOT NULL)
);

-- 주간 활동 미션 (서버가 3개 중 2개를 고른다). progress 는 서버 기록으로만 채운다.
CREATE TABLE business_missions (
    business_id UUID        NOT NULL REFERENCES business_profiles (id),
    week_start  DATE        NOT NULL,
    code        VARCHAR(24) NOT NULL,
    progress    INTEGER     NOT NULL DEFAULT 0,
    target      INTEGER     NOT NULL,
    attempts    INTEGER     NOT NULL DEFAULT 0,
    done_at     TIMESTAMPTZ,
    PRIMARY KEY (business_id, week_start, code),
    CONSTRAINT ck_business_mission CHECK (progress >= 0 AND target > 0 AND attempts >= 0)
);

-- 평판 변화 기록 (정산 때 서버만 쓴다)
CREATE TABLE business_reputation_events (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id      UUID        NOT NULL REFERENCES business_profiles (id),
    settlement_id    UUID        REFERENCES business_settlements (id),
    reason           VARCHAR(24) NOT NULL,
    delta            INTEGER     NOT NULL,
    reputation_after SMALLINT    NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_business_reputation_events ON business_reputation_events (business_id, created_at DESC);

-- 설비 투자: 사유 BUSINESS_INVESTMENT (최신 정의 V20261101082535__add_season_reward_reason 에 더함)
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
 'SEASON_REWARD','BUSINESS_INVESTMENT'));
