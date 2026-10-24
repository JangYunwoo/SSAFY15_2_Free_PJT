-- casino_escrows
-- 카지노 칩 escrow 원장 (서버 다듬기 S8, 설계 D-3).
-- 포커 테이블에 앉을 때 바이인을 한 줄로 잡아 두고(같은 트랜잭션에서 벨 차감), 일어나거나 테이블이 닫히면 정산한다.
-- 판이 끝날 때마다 확정 칩(confirmed_chips)을 적어 두므로, 프로세스가 죽으면 다음 기동 때
-- 남은 OPEN 줄을 "바이인 + 마지막 확정 칩 차이" 로 돌려준다 (REFUNDED). 상태 바꾸기가 한 번만 되므로 멱등.
-- 멱등 키: casino:{table}:{seat}:{session} — seat 은 앉은 사람, session 은 앉을 때마다 새 번호.
-- instance: 이 줄을 연 프로세스 색(blue · green · default). 기동 때는 자기 색 줄만 돌려준다
-- (배포 중엔 다른 색이 아직 테이블을 돌리고 있을 수 있음).

CREATE TABLE casino_escrows (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key VARCHAR(120) NOT NULL,
    game            VARCHAR(16)  NOT NULL,
    table_id        UUID         NOT NULL,
    player_id       UUID         NOT NULL REFERENCES players (id),
    session_id      UUID         NOT NULL,
    instance        VARCHAR(16)  NOT NULL,
    buy_in          BIGINT       NOT NULL,
    buy_in_chips    INTEGER      NOT NULL,
    confirmed_chips INTEGER      NOT NULL,
    status          VARCHAR(16)  NOT NULL DEFAULT 'OPEN',
    final_chips     INTEGER,
    payout          BIGINT,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    settled_at      TIMESTAMPTZ,
    CONSTRAINT uq_casino_escrow_key UNIQUE (idempotency_key),
    CONSTRAINT ck_casino_escrow_buy_in CHECK (buy_in >= 0 AND buy_in_chips > 0 AND confirmed_chips >= 0),
    CONSTRAINT ck_casino_escrow_status CHECK (
        (status = 'OPEN' AND final_chips IS NULL AND payout IS NULL AND settled_at IS NULL)
        OR (status IN ('SETTLED', 'REFUNDED') AND final_chips >= 0 AND payout >= 0 AND settled_at IS NOT NULL)
    )
);

CREATE INDEX ix_casino_escrows_open ON casino_escrows (instance, created_at) WHERE status = 'OPEN';
CREATE INDEX ix_casino_escrows_player ON casino_escrows (player_id, created_at DESC);
