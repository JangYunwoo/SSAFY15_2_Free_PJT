-- casino_chip_slot_spins
CREATE TABLE casino_chip_spins (
    id UUID PRIMARY KEY,
    player_id UUID NOT NULL REFERENCES players(id),
    business_operation_id UUID NOT NULL UNIQUE REFERENCES business_operations(id),
    reel_a SMALLINT NOT NULL CHECK (reel_a BETWEEN 0 AND 9),
    reel_b SMALLINT NOT NULL CHECK (reel_b BETWEEN 0 AND 9),
    reel_c SMALLINT NOT NULL CHECK (reel_c BETWEEN 0 AND 9),
    wager INTEGER NOT NULL CHECK (wager=1),
    payout INTEGER NOT NULL CHECK (payout IN (0,100)),
    chip_balance_after INTEGER NOT NULL CHECK (chip_balance_after>=0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((reel_a=7 AND reel_b=7 AND reel_c=7 AND payout=100)
        OR ((reel_a<>7 OR reel_b<>7 OR reel_c<>7) AND payout=0))
);
CREATE INDEX ix_casino_chip_spins_player_created ON casino_chip_spins(player_id,created_at DESC,id DESC);
