-- Artwork is cosmetic. Combat state is transient; only match lifecycle and final results persist.
CREATE TABLE battle_artworks (
    player_id UUID NOT NULL REFERENCES players(id),
    category_id VARCHAR(16) NOT NULL CHECK (category_id IN ('pistol','rifle','shotgun')),
    revision INTEGER NOT NULL DEFAULT 1,
    art_data TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, category_id)
);
CREATE TABLE battle_matches (
    id UUID PRIMARY KEY,
    rule_version VARCHAR(48) NOT NULL,
    server_run_id UUID NOT NULL,
    status VARCHAR(16) NOT NULL CHECK (status IN ('playing','finished','aborted')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ
);
CREATE TABLE battle_results (
    match_id UUID NOT NULL REFERENCES battle_matches(id),
    player_id UUID NOT NULL REFERENCES players(id),
    placement INTEGER NOT NULL CHECK (placement BETWEEN 1 AND 8),
    kills INTEGER NOT NULL,
    damage BIGINT NOT NULL,
    survived DOUBLE PRECISION NOT NULL,
    PRIMARY KEY (match_id, player_id)
);
CREATE INDEX ix_battle_results_player ON battle_results(player_id, match_id);
