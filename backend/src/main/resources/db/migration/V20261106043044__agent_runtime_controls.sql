-- agent_runtime_controls
CREATE TABLE agent_runtime_controls (
    player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    forced_activity VARCHAR(20),
    stats JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    consumed_at TIMESTAMPTZ
);

ALTER TABLE agent_runtime_controls
    ADD CONSTRAINT ck_agent_runtime_activity
    CHECK (forced_activity IS NULL OR forced_activity IN ('fishing','explore','home','chat'));
