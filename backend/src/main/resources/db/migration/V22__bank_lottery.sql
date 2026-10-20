-- ============================================================================
--  V22 서울섬 은행 · 정시 추첨 로또
--
--   - lottery_rounds  : 회차. 정해진 시각(draw_at)에 모두 같이 추첨한다.
--                       seed 는 회차를 만들 때 정하고 seed_hash 만 미리 공개한다.
--                       추첨 뒤 seed 를 공개하면 누구나 당첨 번호를 다시 계산해 볼 수 있다.
--   - lottery_tickets : 산 표. 번호 4개(1~20). 추첨할 때 맞힌 개수와 당첨금을 채운다.
--
--  당첨금은 서버가 새로 찍지 않는다. 이번 회차 판매금 + 지난 회차 이월금을 등수별로 나누고,
--  은행 몫은 원장 어디에도 지급하지 않아 벨이 줄어드는 곳(sink)이 된다. 규칙은 LotteryRules.
--
--  번호: main 의 V19(generation_charges) 다음. 다른 브랜치가 V20·V21 을 쓰고 있어 V22 로 둔다.
--  coin 사유 제약은 V19 의 14개 값에
--  LOTTERY_TICKET · LOTTERY_PRIZE 를 더한 16개로 다시 만든다 (CoinReasonType 과 같아야 함).
-- ============================================================================

ALTER TABLE coin_transactions DROP CONSTRAINT ck_coin_transaction_reason;
ALTER TABLE coin_transactions ADD CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
    'QUEST_REWARD', 'GAME_REWARD', 'SHOP_PURCHASE', 'VEHICLE_SAVE', 'TAXI_FARE',
    'PROPERTY_BUY', 'PROPERTY_SELL', 'MARKET_BUY', 'MARKET_SELL', 'CREATOR_ROYALTY',
    'REFUND', 'ADMIN_ADJUSTMENT', 'MIGRATION_OPENING_BALANCE', 'VEHICLE_GENERATION',
    'LOTTERY_TICKET', 'LOTTERY_PRIZE'));

CREATE TABLE lottery_rounds (
    id              UUID PRIMARY KEY,
    round_no        INTEGER     NOT NULL,
    draw_at         TIMESTAMPTZ NOT NULL,
    status          VARCHAR(10) NOT NULL DEFAULT 'OPEN',
    ticket_price    BIGINT      NOT NULL,
    seed            CHAR(64)    NOT NULL,
    seed_hash       CHAR(64)    NOT NULL,
    carryover       BIGINT      NOT NULL DEFAULT 0,
    -- 아래는 추첨할 때 채운다
    sales           BIGINT,
    winning_numbers INTEGER[],
    prizes_json     JSONB,
    bank_cut        BIGINT,
    leftover        BIGINT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    drawn_at        TIMESTAMPTZ,
    CONSTRAINT uq_lottery_round_no UNIQUE (round_no),
    CONSTRAINT uq_lottery_round_draw_at UNIQUE (draw_at),
    CONSTRAINT ck_lottery_round_no CHECK (round_no > 0),
    CONSTRAINT ck_lottery_round_status CHECK (status IN ('OPEN', 'DRAWN')),
    CONSTRAINT ck_lottery_round_price CHECK (ticket_price > 0),
    CONSTRAINT ck_lottery_round_seed CHECK (seed ~ '^[0-9a-f]{64}$' AND seed_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_lottery_round_carryover CHECK (carryover >= 0),
    CONSTRAINT ck_lottery_round_drawn CHECK (
        (status = 'OPEN' AND drawn_at IS NULL AND winning_numbers IS NULL)
        OR (status = 'DRAWN' AND drawn_at IS NOT NULL AND winning_numbers IS NOT NULL
            AND sales >= 0 AND bank_cut >= 0 AND leftover >= 0 AND prizes_json IS NOT NULL))
);

CREATE TABLE lottery_tickets (
    id                    UUID PRIMARY KEY,
    round_id              UUID        NOT NULL REFERENCES lottery_rounds (id),
    player_id             UUID        NOT NULL REFERENCES players (id),
    numbers               INTEGER[]   NOT NULL,
    price                 BIGINT      NOT NULL,
    business_operation_id UUID        NOT NULL REFERENCES business_operations (id),
    match_count           SMALLINT,
    prize                 BIGINT,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_lottery_ticket_operation UNIQUE (business_operation_id),
    CONSTRAINT ck_lottery_ticket_numbers CHECK (
        cardinality(numbers) = 4 AND 1 <= ALL (numbers) AND 20 >= ALL (numbers)),
    CONSTRAINT ck_lottery_ticket_price CHECK (price > 0),
    CONSTRAINT ck_lottery_ticket_result CHECK (
        (match_count IS NULL AND prize IS NULL)
        OR (match_count BETWEEN 0 AND 4 AND prize >= 0))
);

CREATE INDEX ix_lottery_tickets_round_player ON lottery_tickets (round_id, player_id);
CREATE INDEX ix_lottery_tickets_player_created ON lottery_tickets (player_id, created_at DESC);
CREATE INDEX ix_lottery_rounds_open_draw ON lottery_rounds (draw_at) WHERE status = 'OPEN';
