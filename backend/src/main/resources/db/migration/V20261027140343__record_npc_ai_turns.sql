CREATE TABLE npc_ai_turns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    npc_code VARCHAR(40) NOT NULL,
    response_hash CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ix_npc_ai_turns_player_created
    ON npc_ai_turns(player_id, created_at DESC);
