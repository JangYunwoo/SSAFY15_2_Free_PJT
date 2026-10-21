-- ============================================================================
--  V26 부동산 경제 MVP (docs/designs/property-economy-mvp.md)
--
--   - property_class_configs : 경제 기능 등급. 차고 슬롯 · 시간당 수입/유지비 · 판매율/수수료 · 오프라인 상한.
--       기존 property_type(STUDIO/DELUXE/PENTHOUSE)은 공간 등급으로 그대로 둔다.
--   - property_parcels.property_class : 필지마다 경제 등급. 기존 행은 property_type 으로 매핑.
--   - property_instances.income_calculated_at : 수익 커서. 기존 행은 지금 시각으로 채워 소급 지급이 없다.
--   - vehicle_instances.parked_property_asset_id / row_version : 차를 세워 둔 내 부동산과 낙관적 버전.
--   - asset_transfers.to_player_id nullable : 시스템 매입(SALE)은 받는 사람이 없다.
--   - coin_transactions PROPERTY_INCOME 사유 · INCOME_CREDIT 다리 : 판매 작업 안에서 미수령 수익과 판매 대금이
--       같은 플레이어 · 같은 작업에 함께 기록되므로 (business_operation_id, leg_type, player_id) 유일 조건을 위해 다리를 나눈다.
--
--  단계식: nullable 추가 → backfill → 제약 → NOT NULL. 이전 유형 제약은 NOT VALID 로 붙인 뒤 VALIDATE 한다.
--  번호: 진행 중인 차량 외형 작업과 겹치지 않게 main 의 V25 다음 V26 으로 둔다.
-- ============================================================================

-- 1) 경제 등급 설정 ------------------------------------------------------------
CREATE TABLE property_class_configs (
    property_class     VARCHAR(20) PRIMARY KEY,
    display_name       VARCHAR(40) NOT NULL,
    garage_slots       INTEGER     NOT NULL,
    hourly_income      BIGINT      NOT NULL,
    hourly_maintenance BIGINT      NOT NULL,
    sell_rate_bp       INTEGER     NOT NULL DEFAULT 9000,
    sell_fee_bp        INTEGER     NOT NULL DEFAULT 500,
    offline_cap_hours  INTEGER     NOT NULL DEFAULT 24,
    CONSTRAINT ck_property_class_code CHECK (property_class IN ('SMALL_GARAGE', 'WORKSHOP', 'SHOP')),
    CONSTRAINT ck_property_class_slots CHECK (garage_slots BETWEEN 0 AND 100),
    CONSTRAINT ck_property_class_income CHECK (hourly_income BETWEEN 0 AND 1000000000),
    CONSTRAINT ck_property_class_maintenance CHECK (hourly_maintenance BETWEEN 0 AND 1000000000),
    CONSTRAINT ck_property_class_sell_rate CHECK (sell_rate_bp BETWEEN 0 AND 10000),
    CONSTRAINT ck_property_class_sell_fee CHECK (sell_fee_bp BETWEEN 0 AND 10000),
    CONSTRAINT ck_property_class_cap CHECK (offline_cap_hours BETWEEN 1 AND 24)
);

INSERT INTO property_class_configs (property_class, display_name, garage_slots, hourly_income, hourly_maintenance) VALUES
 ('SMALL_GARAGE', '작은 차고', 2, 0, 0),
 ('WORKSHOP', '정비소', 4, 12, 6),
 ('SHOP', '상점', 1, 40, 15);

-- 2) 필지 경제 등급: nullable → backfill → FK → NOT NULL ------------------------
ALTER TABLE property_parcels ADD COLUMN property_class VARCHAR(20);
UPDATE property_parcels SET property_class = CASE property_type
    WHEN 'STUDIO' THEN 'SMALL_GARAGE'
    WHEN 'DELUXE' THEN 'WORKSHOP'
    WHEN 'PENTHOUSE' THEN 'SHOP' END
WHERE property_class IS NULL;
ALTER TABLE property_parcels ADD CONSTRAINT fk_property_parcel_class
    FOREIGN KEY (property_class) REFERENCES property_class_configs (property_class);
ALTER TABLE property_parcels ALTER COLUMN property_class SET NOT NULL;

-- 3) 수익 커서: nullable → 기존 행 지금 시각 → NOT NULL. 과거 보유 기간을 소급 지급하지 않는다 --
ALTER TABLE property_instances ADD COLUMN income_calculated_at TIMESTAMPTZ;
UPDATE property_instances SET income_calculated_at = CURRENT_TIMESTAMP WHERE income_calculated_at IS NULL;
ALTER TABLE property_instances ALTER COLUMN income_calculated_at SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE property_instances ALTER COLUMN income_calculated_at SET NOT NULL;

-- 4) 주차: property_instances.owned_asset_id(V15 PRIMARY KEY)를 FK 대상으로. 삭제는 막는다(CASCADE 금지) --
ALTER TABLE vehicle_instances ADD COLUMN parked_property_asset_id UUID NULL;
ALTER TABLE vehicle_instances ADD CONSTRAINT fk_vehicle_instance_parked_property
    FOREIGN KEY (parked_property_asset_id) REFERENCES property_instances (owned_asset_id) ON DELETE RESTRICT;
ALTER TABLE vehicle_instances ADD COLUMN row_version BIGINT NOT NULL DEFAULT 0;
ALTER TABLE vehicle_instances ADD CONSTRAINT ck_vehicle_instance_row_version CHECK (row_version >= 0);

-- 차고별 점유 집계
CREATE INDEX ix_vehicle_instances_parked ON vehicle_instances (parked_property_asset_id)
    WHERE parked_property_asset_id IS NOT NULL;
-- 플레이어별 살아 있는 자산(차량 사용 슬롯 · 보유 부동산 수) 집계
CREATE INDEX ix_owned_assets_owner_live ON owned_assets (owner_player_id, asset_type, lifecycle_status)
    WHERE lifecycle_status <> 'BURNED';
-- 지금 보유 중인 부동산 인스턴스
CREATE INDEX ix_property_instances_held ON property_instances (owned_asset_id) WHERE released_at IS NULL;

-- 5) 소유권 이전: 시스템 매입(SALE)은 받는 사람이 없다 ---------------------------
ALTER TABLE asset_transfers ALTER COLUMN to_player_id DROP NOT NULL;
-- 내 소유권 이력 (보낸 쪽 · 받은 쪽)
CREATE INDEX ix_asset_transfers_from_player ON asset_transfers (from_player_id, created_at DESC) WHERE from_player_id IS NOT NULL;
CREATE INDEX ix_asset_transfers_to_player ON asset_transfers (to_player_id, created_at DESC) WHERE to_player_id IS NOT NULL;
ALTER TABLE asset_transfers ADD CONSTRAINT ck_asset_transfer_parties CHECK (
       (transfer_type = 'CREATE' AND from_player_id IS NULL AND to_player_id IS NOT NULL)
    OR (transfer_type IN ('PURCHASE', 'GIFT') AND from_player_id IS NOT NULL AND to_player_id IS NOT NULL)
    OR (transfer_type = 'SALE' AND from_player_id IS NOT NULL AND to_player_id IS NULL)
    OR (transfer_type = 'ADMIN_RECOVERY' AND to_player_id IS NOT NULL)
) NOT VALID;
ALTER TABLE asset_transfers VALIDATE CONSTRAINT ck_asset_transfer_parties;

-- 6) 원장: 부동산 수익 사유 · 수익 다리 -------------------------------------------
ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
    'QUEST_REWARD', 'GAME_REWARD', 'SHOP_PURCHASE', 'VEHICLE_SAVE', 'TAXI_FARE',
    'PROPERTY_BUY', 'PROPERTY_SELL', 'MARKET_BUY', 'MARKET_SELL', 'CREATOR_ROYALTY',
    'REFUND', 'ADMIN_ADJUSTMENT', 'MIGRATION_OPENING_BALANCE', 'VEHICLE_GENERATION',
    'LOTTERY_TICKET', 'LOTTERY_PRIZE', 'LOAN_DISBURSE', 'LOAN_REPAY', 'PROPERTY_INCOME'));

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_leg;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_leg
    CHECK (leg_type IN ('PRIMARY', 'BUYER_DEBIT', 'CREATOR_CREDIT', 'SELLER_CREDIT', 'PLATFORM_FEE', 'LOAN_CREDIT', 'INCOME_CREDIT'));
