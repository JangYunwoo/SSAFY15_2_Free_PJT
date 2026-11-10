-- fishing_rod_durability
CREATE TABLE player_fishing_rods (
    player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    durability INTEGER NOT NULL DEFAULT 100 CHECK (durability BETWEEN 0 AND 100),
    repair_id UUID,
    repair_ready_at TIMESTAMPTZ,
    CHECK (repair_ready_at IS NULL OR repair_id IS NOT NULL)
);
