-- fishing_rod_repeat_restrictions
ALTER TABLE player_fishing_rods
    ADD COLUMN depleted_warning_at TIMESTAMPTZ,
    ADD COLUMN depleted_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (depleted_attempts BETWEEN 0 AND 5),
    ADD COLUMN restriction_level SMALLINT NOT NULL DEFAULT 0 CHECK (restriction_level BETWEEN 0 AND 3),
    ADD COLUMN last_restricted_at TIMESTAMPTZ,
    ADD COLUMN restricted_until TIMESTAMPTZ;

-- 요청 재전송은 새 시도로 세지 않는다. 플레이어별 24시간을 보관한다.
CREATE TABLE fishing_rod_attempt_receipts (
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    request_key VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, request_key)
);
CREATE INDEX ix_fishing_rod_attempt_receipts_age ON fishing_rod_attempt_receipts(player_id, created_at);
