CREATE TABLE player_map_exploration_cells (
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    cell_x INTEGER NOT NULL,
    cell_z INTEGER NOT NULL,
    discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, cell_x, cell_z)
);

CREATE INDEX ix_player_map_exploration_cells_time
    ON player_map_exploration_cells(player_id, discovered_at DESC);
