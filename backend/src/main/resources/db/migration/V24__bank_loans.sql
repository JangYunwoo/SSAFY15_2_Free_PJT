-- ============================================================================
--  V24 서울섬 은행 대출 (주택담보 · 집 담보 현금)
--
--   - loans : 대출 한 건. 담보는 언제나 내 집(owned_assets PROPERTY) 한 채다.
--       MORTGAGE  집을 살 때 모자란 만큼 빌림. 대출금은 지갑을 거쳐 그 자리에서 집값으로 나감.
--       CASH      가진 집을 담보로 현금을 빌림. 지갑에 들어옴.
--     이자는 남은 원금에 하루 daily_rate_bps(만분율) 단리. 실제 시간 기준이라 접속하지 않아도 붙는다.
--     accrued_until 까지는 interest_left 에 반영됨. 조회·상환할 때 그 뒤로 지난 날만큼 더한다.
--     due_at(빌린 날 + 14일)까지 다 갚아야 하고, foreclose_at(+7일 유예)까지도 못 갚으면 담보 집을 압류한다.
--     기간은 빌릴 때 계산해 저장한다 — 나중에 설정이 바뀌어도 이미 빌린 대출의 약속은 그대로.
--   - property_instances.released_at : 압류된 집. 같은 필지를 다시 분양할 수 있게 유일 조건을
--     "지금 누가 가진 집" 으로만 좁힌다. 지난 소유 기록은 지우지 않는다.
--
--  벨 원장: 대출금 지급 LOAN_DISBURSE(+), 상환 LOAN_REPAY(-).
--  주택담보는 한 작업 안에서 대출금(+)과 집값(-)이 같은 플레이어에게 같이 기록되므로
--  (business_operation_id, leg_type, player_id) 유일 조건을 위해 대출금은 LOAN_CREDIT 다리로 둔다.
--
--  번호: 다른 브랜치가 V23 을 쓰고 있어 V24 로 둔다.
-- ============================================================================

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
    'QUEST_REWARD', 'GAME_REWARD', 'SHOP_PURCHASE', 'VEHICLE_SAVE', 'TAXI_FARE',
    'PROPERTY_BUY', 'PROPERTY_SELL', 'MARKET_BUY', 'MARKET_SELL', 'CREATOR_ROYALTY',
    'REFUND', 'ADMIN_ADJUSTMENT', 'MIGRATION_OPENING_BALANCE', 'VEHICLE_GENERATION',
    'LOTTERY_TICKET', 'LOTTERY_PRIZE', 'LOAN_DISBURSE', 'LOAN_REPAY'));

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_leg;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_leg
    CHECK (leg_type IN ('PRIMARY', 'BUYER_DEBIT', 'CREATOR_CREDIT', 'SELLER_CREDIT', 'PLATFORM_FEE', 'LOAN_CREDIT'));

-- 압류된 집: 소유 기록은 남기고, 필지는 다시 분양할 수 있게
ALTER TABLE property_instances ADD COLUMN released_at TIMESTAMPTZ;
ALTER TABLE property_instances DROP CONSTRAINT uq_property_instance_parcel;
CREATE UNIQUE INDEX uq_property_instance_parcel_held ON property_instances (parcel_id) WHERE released_at IS NULL;

CREATE TABLE loans (
    id                    UUID PRIMARY KEY,
    player_id             UUID        NOT NULL REFERENCES players (id),
    kind                  VARCHAR(10) NOT NULL,
    collateral_asset_id   UUID        NOT NULL REFERENCES owned_assets (id),
    principal             BIGINT      NOT NULL,
    principal_left        BIGINT      NOT NULL,
    interest_left         BIGINT      NOT NULL DEFAULT 0,
    interest_paid         BIGINT      NOT NULL DEFAULT 0,
    daily_rate_bps        INTEGER     NOT NULL,
    accrued_until         TIMESTAMPTZ NOT NULL,
    due_at                TIMESTAMPTZ NOT NULL,
    foreclose_at          TIMESTAMPTZ NOT NULL,
    status                VARCHAR(12) NOT NULL DEFAULT 'ACTIVE',
    business_operation_id UUID        NOT NULL REFERENCES business_operations (id),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at             TIMESTAMPTZ,
    CONSTRAINT uq_loan_operation UNIQUE (business_operation_id),
    CONSTRAINT ck_loan_kind CHECK (kind IN ('MORTGAGE', 'CASH')),
    CONSTRAINT ck_loan_amounts CHECK (principal > 0 AND principal_left BETWEEN 0 AND principal
        AND interest_left >= 0 AND interest_paid >= 0),
    CONSTRAINT ck_loan_rate CHECK (daily_rate_bps BETWEEN 0 AND 10000),
    CONSTRAINT ck_loan_dates CHECK (due_at > created_at AND foreclose_at >= due_at),
    CONSTRAINT ck_loan_status CHECK (
        (status = 'ACTIVE' AND closed_at IS NULL)
        OR (status = 'PAID' AND closed_at IS NOT NULL AND principal_left = 0 AND interest_left = 0)
        OR (status = 'FORECLOSED' AND closed_at IS NOT NULL))
);

CREATE INDEX ix_loans_player_status ON loans (player_id, status, created_at DESC);
CREATE INDEX ix_loans_active_collateral ON loans (collateral_asset_id) WHERE status = 'ACTIVE';
CREATE INDEX ix_loans_active_foreclose ON loans (foreclose_at) WHERE status = 'ACTIVE';
