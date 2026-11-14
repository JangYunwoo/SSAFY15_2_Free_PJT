-- agent_driving_exams
ALTER TABLE driving_license_tests ADD COLUMN agent_exam JSONB;
CREATE TABLE agent_driving_skills (
    player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    steering DOUBLE PRECISION NOT NULL,
    braking DOUBLE PRECISION NOT NULL,
    parking DOUBLE PRECISION NOT NULL,
    reaction DOUBLE PRECISION NOT NULL,
    speed_control DOUBLE PRECISION NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ,
    CONSTRAINT ck_agent_driving_skills CHECK (
        steering BETWEEN 0 AND 1 AND braking BETWEEN 0 AND 1 AND parking BETWEEN 0 AND 1
        AND reaction BETWEEN 0 AND 1 AND speed_control BETWEEN 0 AND 1)
);
CREATE TABLE agent_showroom_purchases (
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    model_code VARCHAR(40) NOT NULL REFERENCES vehicle_models(model_code),
    vehicle_asset_id UUID NOT NULL REFERENCES owned_assets(id),
    purchased_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY(player_id, model_code)
);
