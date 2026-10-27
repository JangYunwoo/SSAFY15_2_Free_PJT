-- Multicampus idle learning sessions and permanent development experience.
CREATE TABLE development_xp_accounts (
    player_id  UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    total_xp   INTEGER NOT NULL DEFAULT 0 CHECK (total_xp >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE learning_sessions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id           UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    duration_minutes    SMALLINT NOT NULL CHECK (duration_minutes IN (30, 120, 240, 480)),
    base_xp             SMALLINT NOT NULL CHECK (base_xp > 0),
    reward_xp           SMALLINT NOT NULL CHECK (reward_xp > 0 AND reward_xp <= base_xp),
    reward_period_start TIMESTAMPTZ NOT NULL,
    status              VARCHAR(12) NOT NULL CHECK (status IN ('STARTED', 'COMPLETED', 'CLAIMED')),
    started_at          TIMESTAMPTZ NOT NULL,
    completes_at        TIMESTAMPTZ NOT NULL,
    completed_at        TIMESTAMPTZ,
    claimed_at          TIMESTAMPTZ,
    start_operation_id  UUID NOT NULL UNIQUE REFERENCES business_operations(id),
    claim_operation_id  UUID UNIQUE REFERENCES business_operations(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_learning_completion_after_start CHECK (completes_at > started_at),
    CONSTRAINT ck_learning_session_state CHECK (
        (status = 'STARTED' AND completed_at IS NULL AND claimed_at IS NULL AND claim_operation_id IS NULL)
        OR (status = 'COMPLETED' AND completed_at IS NOT NULL AND claimed_at IS NULL AND claim_operation_id IS NULL)
        OR (status = 'CLAIMED' AND completed_at IS NOT NULL AND claimed_at IS NOT NULL AND claim_operation_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX uq_learning_sessions_player_open
    ON learning_sessions(player_id)
    WHERE status IN ('STARTED', 'COMPLETED');

CREATE INDEX ix_learning_sessions_player_created
    ON learning_sessions(player_id, created_at DESC);

CREATE INDEX ix_learning_sessions_reward_period
    ON learning_sessions(player_id, reward_period_start);

CREATE TABLE development_xp_transactions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id             UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    session_id            UUID NOT NULL UNIQUE REFERENCES learning_sessions(id),
    amount                SMALLINT NOT NULL CHECK (amount > 0),
    balance_after         INTEGER NOT NULL CHECK (balance_after >= amount),
    business_operation_id UUID NOT NULL UNIQUE REFERENCES business_operations(id),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX ix_development_xp_transactions_player_created
    ON development_xp_transactions(player_id, created_at DESC);
