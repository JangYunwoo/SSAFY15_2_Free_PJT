-- 12단계: 차량 디자인 사용권 거래 (차 소유권 거래와 따로)
--  - 판매 글은 바꿀 수 없는 저장 기록(vehicle_customization_snapshots) 하나를 가리킨다. 판 뒤 원본을 고쳐도 산 사람 디자인은 그대로
--  - 산 사람은 영구 사용권을 갖는다 (한 사람이 같은 기록을 두 번 살 수 없음). 판매를 멈춰도 사용권은 남는다
--  - 산 디자인으로 만든 preset 은 license_id 를 달고 다시 팔 수 없다 (복제해도 따라감)

CREATE TABLE design_listings (
    id                      UUID PRIMARY KEY,
    snapshot_id             UUID NOT NULL REFERENCES vehicle_customization_snapshots(id),
    seller_player_id        UUID NOT NULL REFERENCES players(id),
    name                    VARCHAR(40) NOT NULL,
    price                   BIGINT NOT NULL,
    status                  VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
    compatible_body_classes VARCHAR(40) NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    stopped_at              TIMESTAMPTZ,
    CONSTRAINT ck_design_listing_price CHECK (price BETWEEN 1 AND 1000000),
    CONSTRAINT ck_design_listing_status CHECK (status IN ('ACTIVE', 'STOPPED')),
    CONSTRAINT ck_design_listing_stopped CHECK ((status = 'STOPPED') = (stopped_at IS NOT NULL))
);
-- 같은 기록은 동시에 한 판매 글만
CREATE UNIQUE INDEX ux_design_listing_active_snapshot ON design_listings(snapshot_id) WHERE status = 'ACTIVE';
CREATE INDEX ix_design_listing_active ON design_listings(created_at DESC, id DESC) WHERE status = 'ACTIVE';

CREATE TABLE design_licenses (
    id                    UUID PRIMARY KEY,
    listing_id            UUID NOT NULL REFERENCES design_listings(id),
    snapshot_id           UUID NOT NULL REFERENCES vehicle_customization_snapshots(id),
    buyer_player_id       UUID NOT NULL REFERENCES players(id),
    seller_player_id      UUID NOT NULL REFERENCES players(id),
    price                 BIGINT NOT NULL,
    seller_earnings       BIGINT NOT NULL,
    platform_fee          BIGINT NOT NULL,
    business_operation_id UUID NOT NULL REFERENCES business_operations(id),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_design_license_money CHECK (price > 0 AND seller_earnings >= 0 AND platform_fee >= 0
        AND seller_earnings + platform_fee = price),
    CONSTRAINT ck_design_license_not_self CHECK (buyer_player_id <> seller_player_id)
);
-- 두 번 결제 방지의 마지막 벽: 같은 기록의 사용권은 한 사람에 하나
CREATE UNIQUE INDEX ux_design_license_buyer_snapshot ON design_licenses(snapshot_id, buyer_player_id);
CREATE INDEX ix_design_license_buyer ON design_licenses(buyer_player_id, created_at DESC);

ALTER TABLE vehicle_customizations ADD COLUMN license_id UUID REFERENCES design_licenses(id);

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
 'QUEST_REWARD','GAME_REWARD','SHOP_PURCHASE','VEHICLE_SAVE','TAXI_FARE','PROPERTY_BUY','PROPERTY_SELL',
 'MARKET_BUY','MARKET_SELL','CREATOR_ROYALTY','REFUND','ADMIN_ADJUSTMENT','MIGRATION_OPENING_BALANCE',
 'VEHICLE_GENERATION','LOTTERY_TICKET','LOTTERY_PRIZE','LOAN_DISBURSE','LOAN_REPAY','PROPERTY_INCOME','PROPERTY_BUILD',
 'CASINO_BET','CASINO_PRIZE','VEHICLE_MODEL_PURCHASE',
 'FARM_SEED_BUY','FARM_CROP_SELL','FARM_EXPAND',
 'DESIGN_LICENSE_BUY','DESIGN_LICENSE_SELL'));
