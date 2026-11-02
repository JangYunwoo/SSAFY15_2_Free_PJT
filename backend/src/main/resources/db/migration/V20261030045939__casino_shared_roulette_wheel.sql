-- casino_shared_roulette_wheel
CREATE TABLE casino_roulette_wheel (
    id INTEGER PRIMARY KEY CHECK (id=1),
    round_no BIGINT NOT NULL DEFAULT 0
);
INSERT INTO casino_roulette_wheel(id) VALUES (1);

CREATE TABLE casino_roulette_presence (
    player_id UUID PRIMARY KEY REFERENCES players(id),
    seat_no INTEGER UNIQUE CHECK (seat_no BETWEEN 1 AND 9),
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE casino_roulette_wheel_rounds (
    id UUID PRIMARY KEY,
    round_no BIGINT NOT NULL UNIQUE,
    started_at TIMESTAMPTZ NOT NULL,
    betting_closes_at TIMESTAMPTZ NOT NULL,
    result_at TIMESTAMPTZ NOT NULL,
    next_round_at TIMESTAMPTZ NOT NULL,
    segment INTEGER CHECK (segment BETWEEN 0 AND 29),
    multiplier INTEGER CHECK (multiplier IN (0,1,3,5,10,20)),
    settled_at TIMESTAMPTZ,
    CHECK (betting_closes_at IN (started_at+interval '24 seconds',started_at+interval '30 seconds')),
    CHECK (result_at=betting_closes_at+interval '5.2 seconds'),
    CHECK (next_round_at=result_at+interval '0.8 seconds'),
    CHECK ((segment IS NULL)=(multiplier IS NULL)),
    CHECK (settled_at IS NULL OR segment IS NOT NULL)
);

CREATE TABLE casino_roulette_wheel_bets (
    round_id UUID NOT NULL REFERENCES casino_roulette_wheel_rounds(id),
    player_id UUID NOT NULL REFERENCES players(id),
    amount INTEGER NOT NULL CHECK (amount>0 AND amount<=107374182),
    payout INTEGER CHECK (payout>=0),
    bet_operation_id UUID NOT NULL REFERENCES business_operations(id),
    settlement_operation_id UUID REFERENCES business_operations(id),
    PRIMARY KEY (round_id,player_id)
);
CREATE INDEX ix_roulette_wheel_bets_pending ON casino_roulette_wheel_bets(player_id) WHERE payout IS NULL;
