CREATE TABLE daily_quest_bonus_claims (
    id UUID PRIMARY KEY,
    player_id UUID NOT NULL REFERENCES players(id),
    period_start TIMESTAMPTZ NOT NULL,
    reward_coins BIGINT NOT NULL CHECK (reward_coins > 0),
    claimed_at TIMESTAMPTZ NOT NULL,
    UNIQUE (player_id, period_start)
);
