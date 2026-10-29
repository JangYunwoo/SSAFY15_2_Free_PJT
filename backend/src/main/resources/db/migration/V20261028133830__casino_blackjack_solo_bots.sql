-- Solo blackjack seats are simulated opponents. They never own a player wallet.
ALTER TABLE casino_blackjack_rooms ADD COLUMN solo BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE casino_blackjack_round_bots (
    round_id UUID NOT NULL REFERENCES casino_blackjack_rounds(id),
    seat_no SMALLINT NOT NULL CHECK (seat_no IN (2, 3)),
    nickname VARCHAR(30) NOT NULL,
    wager BIGINT NOT NULL CHECK (wager > 0),
    cards TEXT NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL DEFAULT 'WAITING'
        CHECK (status IN ('WAITING', 'STAND', 'BUST', 'BLACKJACK')),
    payout BIGINT CHECK (payout >= 0),
    PRIMARY KEY (round_id, seat_no)
);
