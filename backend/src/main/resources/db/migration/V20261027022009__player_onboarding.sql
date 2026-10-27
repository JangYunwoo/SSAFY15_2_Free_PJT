CREATE TABLE player_onboarding (
    player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    version SMALLINT NOT NULL,
    control_state VARCHAR(20) NOT NULL,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    completed_race_id UUID REFERENCES racing_results(race_id),
    completed_vehicle_asset_id UUID REFERENCES owned_assets(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_player_onboarding_version CHECK (version > 0),
    CONSTRAINT ck_player_onboarding_control_state CHECK (control_state IN ('NOT_STARTED', 'ACTIVE', 'SKIPPED')),
    CONSTRAINT ck_player_onboarding_started CHECK (control_state = 'NOT_STARTED' OR started_at IS NOT NULL),
    CONSTRAINT ck_player_onboarding_completion CHECK (
        (completed_at IS NULL AND completed_race_id IS NULL AND completed_vehicle_asset_id IS NULL)
        OR (completed_at IS NOT NULL AND completed_race_id IS NOT NULL AND completed_vehicle_asset_id IS NOT NULL)
    )
);

-- Existing residents must never receive an unsolicited onboarding prompt.
INSERT INTO player_onboarding(player_id, version, control_state, started_at, created_at, updated_at)
SELECT id, 1, 'SKIPPED', now(), now(), now()
FROM players
ON CONFLICT (player_id) DO NOTHING;
