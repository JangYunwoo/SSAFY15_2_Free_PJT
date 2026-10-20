-- ============================================================================
--  V20 생성 AI 차량 거래 (6/12, Beta v2)
--
--   창작 거래소(V10)는 "디자인 버전의 사용권"을 여러 번 판다. 이 표는 그와 다르게
--   "실제 자동차 한 대(owned_assets)의 소유권"을 한 번 판다. 팔리면 소유자가 바뀌고
--   판매 글은 SOLD 로 닫힌다. 같은 차를 새 소유자가 다시 올리면 새 판매 글이 생긴다.
--
--   - 판매 가능: 생성 성공(SUCCEEDED) + 검사 통과(PASSED) + 저장 완료(영구 GLB) + ACTIVE + tradable
--   - 차 한 대에 판매 중 글은 하나 (uq_vehicle_listing_active)
--   - 판매 글 하나에 거래는 하나 (vehicle_trades.listing_id UNIQUE) → 동시 구매 중 하나만 성공
--   - 판매자 정산 원장 다리 SELLER_CREDIT 추가. 창작 거래소의 CREATOR_CREDIT 와 구분한다.
-- ============================================================================

CREATE TABLE vehicle_listings (
    id               UUID PRIMARY KEY,
    vehicle_asset_id UUID        NOT NULL REFERENCES owned_assets (id),
    seller_player_id UUID        NOT NULL REFERENCES players (id),
    price            BIGINT      NOT NULL CHECK (price BETWEEN 1 AND 1000000000),
    listing_version  BIGINT      NOT NULL DEFAULT 1 CHECK (listing_version > 0),
    status           VARCHAR(20) NOT NULL CHECK (status IN ('ACTIVE', 'SOLD', 'CANCELLED')),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    sold_at          TIMESTAMPTZ,
    cancelled_at     TIMESTAMPTZ,
    CONSTRAINT ck_vehicle_listing_status_time CHECK (
        (status = 'ACTIVE' AND sold_at IS NULL AND cancelled_at IS NULL)
        OR (status = 'SOLD' AND sold_at IS NOT NULL AND cancelled_at IS NULL)
        OR (status = 'CANCELLED' AND cancelled_at IS NOT NULL AND sold_at IS NULL))
);

CREATE UNIQUE INDEX uq_vehicle_listing_active ON vehicle_listings (vehicle_asset_id) WHERE status = 'ACTIVE';
CREATE INDEX idx_vehicle_listing_cursor ON vehicle_listings (created_at DESC, id DESC) WHERE status = 'ACTIVE';
CREATE INDEX idx_vehicle_listing_seller ON vehicle_listings (seller_player_id, created_at DESC, id DESC);

CREATE TABLE vehicle_trades (
    id                    UUID PRIMARY KEY,
    listing_id            UUID        NOT NULL UNIQUE REFERENCES vehicle_listings (id),
    vehicle_asset_id      UUID        NOT NULL REFERENCES owned_assets (id),
    buyer_player_id       UUID        NOT NULL REFERENCES players (id),
    seller_player_id      UUID        NOT NULL REFERENCES players (id),
    listing_version       BIGINT      NOT NULL,
    price                 BIGINT      NOT NULL CHECK (price > 0),
    seller_earnings       BIGINT      NOT NULL CHECK (seller_earnings >= 0),
    platform_fee          BIGINT      NOT NULL CHECK (platform_fee >= 0),
    fee_bps               INTEGER     NOT NULL CHECK (fee_bps BETWEEN 0 AND 10000),
    business_operation_id UUID        NOT NULL UNIQUE REFERENCES business_operations (id),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (price = seller_earnings + platform_fee),
    CHECK (buyer_player_id <> seller_player_id)
);

CREATE INDEX idx_vehicle_trade_buyer ON vehicle_trades (buyer_player_id, created_at DESC, id DESC);
CREATE INDEX idx_vehicle_trade_seller ON vehicle_trades (seller_player_id, created_at DESC, id DESC);
CREATE INDEX idx_vehicle_trade_asset ON vehicle_trades (vehicle_asset_id, created_at DESC);

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_leg;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_leg
    CHECK (leg_type IN ('PRIMARY', 'BUYER_DEBIT', 'CREATOR_CREDIT', 'SELLER_CREDIT', 'PLATFORM_FEE'));

-- 지금까지 저장한 생성 차량은 tradable=false 로 만들어졌다. 생성 계보가 있는 차만 거래 가능으로 올린다.
-- 운영자는 이 값을 false 로 내려 특정 차의 신규 판매를 막을 수 있다.
UPDATE owned_assets a
   SET tradable = true
 WHERE a.asset_type = 'VEHICLE'
   AND EXISTS (SELECT 1 FROM generated_assets g WHERE g.owned_asset_id = a.id);
