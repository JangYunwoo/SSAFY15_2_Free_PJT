-- economy_anomalies (13번 8장 · 10장 #5): 일 배치가 찾은 이상 거래 (규칙 · 근거 · 금액), 관리자 "확인함".
-- 같은 날을 다시 계산하면 확인 안 한 행은 지우고 다시 넣고, 확인한 행은 근거만 갱신한다 (확인 기록 유지).
CREATE TABLE economy_anomalies (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    day             DATE         NOT NULL,
    rule            VARCHAR(32)  NOT NULL,
    player_id       UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    dim_key         VARCHAR(80)  NOT NULL DEFAULT '',
    amount          BIGINT       NOT NULL DEFAULT 0,
    evidence        JSONB        NOT NULL DEFAULT '{}'::jsonb,
    detected_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    acknowledged_at TIMESTAMPTZ,
    acknowledged_by UUID REFERENCES players (id) ON DELETE SET NULL,
    ack_note        VARCHAR(500),
    CONSTRAINT uq_economy_anomaly UNIQUE (day, rule, player_id, dim_key),
    CONSTRAINT ck_economy_anomaly_rule CHECK (rule IN (
        'HOURLY_EXCESS', 'CAP_FAST_GAME', 'CAP_FAST_FISH', 'FUNNEL_PAIR', 'FUNNEL_NEW_ACCOUNT',
        'LEDGER_MISMATCH', 'DIRECT_WRITE', 'CASINO_PROFIT', 'CASINO_RTP'))
);

CREATE INDEX idx_economy_anomalies_day ON economy_anomalies (day DESC, rule);
CREATE INDEX idx_economy_anomalies_open ON economy_anomalies (day DESC) WHERE acknowledged_at IS NULL;
