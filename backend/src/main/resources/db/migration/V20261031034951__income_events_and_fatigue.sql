-- 2번작업 4단계: 콘텐츠별 수입 원장 (반복 피로도 · 시간당 순수입 p50/p90).
-- coin_transactions 는 사유(reason_type)만 있어 GAME_REWARD 안에서 카트 · 미니게임 · 서바이벌을 구분하지 못한다.
-- 보상 경로가 지급 직전에 한 줄씩 남긴다. base_amount = 피로도 · 하루 한도 전 금액, paid_amount = 실제 지급액(0 가능).
CREATE TABLE income_events (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id   UUID        NOT NULL REFERENCES players (id),
    content_key VARCHAR(30) NOT NULL,
    base_amount BIGINT      NOT NULL,
    paid_amount BIGINT      NOT NULL,
    fatigue_bps INTEGER     NOT NULL DEFAULT 10000,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_income_event_amounts CHECK (base_amount >= 0 AND paid_amount >= 0 AND paid_amount <= base_amount),
    CONSTRAINT ck_income_event_fatigue CHECK (fatigue_bps BETWEEN 0 AND 10000)
);

CREATE INDEX ix_income_events_player_time ON income_events (player_id, created_at DESC);
CREATE INDEX ix_income_events_content_time ON income_events (content_key, created_at);
