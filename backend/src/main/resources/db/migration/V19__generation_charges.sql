-- ============================================================================
--  V19 AI 자동차 생성 비용 정산
--
--  지금까지는 생성·미리보기가 무료였고 저장(VEHICLE_SAVE)에서만 코인이 빠졌다.
--  이제 생성 요청 자체에 서버 설정 비용(app.generation.cost-coins)을 받는다 (D-26).
--
--  정산 모델: "접수 때 즉시 차감 -> 종료 때 확정 또는 환불"
--   - 접수(또는 사용자 재생성)할 때 잔액에서 바로 빼고 원장(VEHICLE_GENERATION, 음수)을 남긴다.
--     docs/mvp.md §5.2 의 coin_holds("잔액은 그대로 두고 HELD 합계를 뺀 값을 사용 가능액으로")
--     를 쓰지 않는 이유: 상점·저장 같은 다른 결제 경로가 모두 coin_balance 를 그대로 보고
--     차감한다. 잔액을 그대로 두면 그 경로들이 묶인 코인까지 써 버린다.
--   - SUCCEEDED 로 끝나면 CAPTURED (코인 이동 없음, 상태만 확정).
--   - FAILED · TIMEOUT · CANCELLED 로 끝나면 REFUNDED. 원장(REFUND, 양수)을 새로 추가한다.
--     과거 원장은 고치지 않는다.
--
--  한 번만 정산되는 근거
--   - HELD -> CAPTURED/REFUNDED 는 HELD 행을 잠근 뒤에만 바꾼다. 이미 정산된 행은 다시 집히지 않는다.
--   - uq_generation_charge_held: 한 작업에 미정산 차감은 동시에 하나뿐이다.
--   - uq_generation_charge_seq: 한 작업의 같은 시도(최초=0, 사용자 재생성=1..n)는 한 번만 청구된다.
--   - ck_player_coin_balance(V1) 가 음수 잔액의 마지막 방어선이다.
-- ============================================================================

BEGIN;

-- 원장 사유에 생성 비용을 추가한다 (CoinReasonType 과 값이 같아야 한다).
ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
    'QUEST_REWARD', 'GAME_REWARD', 'SHOP_PURCHASE', 'VEHICLE_SAVE', 'TAXI_FARE',
    'PROPERTY_BUY', 'PROPERTY_SELL', 'MARKET_BUY', 'MARKET_SELL', 'CREATOR_ROYALTY',
    'REFUND', 'ADMIN_ADJUSTMENT', 'MIGRATION_OPENING_BALANCE', 'VEHICLE_GENERATION'));

CREATE TABLE generation_charges (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    generation_job_id      UUID        NOT NULL REFERENCES generation_jobs (id),
    player_id              UUID        NOT NULL REFERENCES players (id),
    -- 0 = 최초 생성, n = n번째 사용자 재생성 (generation_jobs.user_retry_count 와 같은 값)
    charge_seq             INTEGER     NOT NULL,
    amount                 BIGINT      NOT NULL,
    status                 VARCHAR(20) NOT NULL DEFAULT 'HELD',
    -- 멱등성 키가 있는 접수 요청일 때만 채운다. 사용자 재생성은 작업 행 잠금으로 중복을 막는다.
    business_operation_id  UUID        REFERENCES business_operations (id),
    debit_transaction_id   UUID        NOT NULL REFERENCES coin_transactions (id),
    refund_transaction_id  UUID        REFERENCES coin_transactions (id),
    -- 정산을 일으킨 작업 종료 상태 (SUCCEEDED · FAILED · TIMEOUT · CANCELLED)
    settled_job_status     VARCHAR(20),
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    settled_at             TIMESTAMPTZ,
    CONSTRAINT uq_generation_charge_seq UNIQUE (generation_job_id, charge_seq),
    CONSTRAINT uq_generation_charge_debit UNIQUE (debit_transaction_id),
    CONSTRAINT uq_generation_charge_refund UNIQUE (refund_transaction_id),
    CONSTRAINT ck_generation_charge_amount CHECK (amount > 0),
    CONSTRAINT ck_generation_charge_seq CHECK (charge_seq >= 0),
    CONSTRAINT ck_generation_charge_status CHECK (status IN ('HELD', 'CAPTURED', 'REFUNDED')),
    -- 미정산이면 정산 정보가 비어 있고, 정산됐으면 반드시 채워져 있다.
    CONSTRAINT ck_generation_charge_settled CHECK (
        (status = 'HELD' AND settled_at IS NULL AND settled_job_status IS NULL)
        OR (status <> 'HELD' AND settled_at IS NOT NULL AND settled_job_status IS NOT NULL)),
    -- 환불 원장은 REFUNDED 일 때만, 그리고 반드시 있다.
    CONSTRAINT ck_generation_charge_refund CHECK (
        (status = 'REFUNDED') = (refund_transaction_id IS NOT NULL))
);

CREATE UNIQUE INDEX uq_generation_charge_held
    ON generation_charges (generation_job_id)
    WHERE status = 'HELD';

-- 사용자별 거래 내역 조회와 운영 점검("HELD 로 오래 남은 차감")용
CREATE INDEX ix_generation_charges_player_created
    ON generation_charges (player_id, created_at DESC, id DESC);
CREATE INDEX ix_generation_charges_held_created
    ON generation_charges (created_at)
    WHERE status = 'HELD';

COMMIT;
