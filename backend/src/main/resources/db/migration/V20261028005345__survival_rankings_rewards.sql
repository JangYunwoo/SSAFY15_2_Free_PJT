-- survival_rankings_rewards
CREATE TABLE survival_runs (
    id UUID PRIMARY KEY,
    mode VARCHAR(8) NOT NULL CHECK (mode IN ('solo', 'coop')),
    participants INTEGER NOT NULL CHECK (participants BETWEEN 1 AND 6),
    team_key TEXT NOT NULL,
    elapsed_seconds INTEGER NOT NULL CHECK (elapsed_seconds >= 0),
    kills INTEGER NOT NULL CHECK (kills >= 0),
    boss_kills INTEGER NOT NULL CHECK (boss_kills >= 0),
    score INTEGER NOT NULL CHECK (score >= 0),
    ranked BOOLEAN NOT NULL,
    finished_at TIMESTAMPTZ NOT NULL,
    CHECK ((mode='solo' AND participants=1) OR (mode='coop' AND participants BETWEEN 2 AND 6))
);
CREATE INDEX survival_runs_leaderboard ON survival_runs(mode, participants, finished_at, score DESC) WHERE ranked;
CREATE TABLE survival_run_players (
    run_id UUID NOT NULL REFERENCES survival_runs(id),
    player_id UUID NOT NULL REFERENCES players(id),
    eligible BOOLEAN NOT NULL,
    active_seconds INTEGER NOT NULL,
    boss_contributions INTEGER NOT NULL,
    revives INTEGER NOT NULL,
    time_coins INTEGER NOT NULL,
    boss_coins INTEGER NOT NULL,
    daily_bonus INTEGER NOT NULL,
    requested_coins INTEGER NOT NULL,
    awarded_coins INTEGER NOT NULL,
    PRIMARY KEY (run_id, player_id)
);
CREATE INDEX survival_run_players_player ON survival_run_players(player_id, run_id);
CREATE TABLE survival_daily_bonus (
    player_id UUID NOT NULL REFERENCES players(id),
    period_start TIMESTAMPTZ NOT NULL,
    run_id UUID NOT NULL REFERENCES survival_runs(id),
    PRIMARY KEY (player_id, period_start)
);
