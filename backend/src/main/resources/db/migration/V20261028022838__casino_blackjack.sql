-- Persistent multiplayer blackjack. One room has at most one active round;
-- each wager and payout is independently idempotent across server restarts.
CREATE TABLE casino_blackjack_rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_name VARCHAR(30) NOT NULL,
    password_hash VARCHAR(255),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    phase VARCHAR(16) NOT NULL DEFAULT 'START' CHECK (phase IN ('START', 'BETTING', 'PLAYING', 'COMPLETE')),
    round_no BIGINT NOT NULL DEFAULT 0 CHECK (round_no >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_blackjack_room_name CHECK (room_name = btrim(room_name) AND room_name <> '')
);

CREATE TABLE casino_blackjack_members (
    room_id UUID NOT NULL REFERENCES casino_blackjack_rooms(id),
    player_id UUID NOT NULL REFERENCES players(id),
    seat_no SMALLINT NOT NULL CHECK (seat_no BETWEEN 1 AND 6),
    join_order BIGINT GENERATED ALWAYS AS IDENTITY,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (room_id, player_id),
    UNIQUE (player_id), UNIQUE (room_id, seat_no)
);
CREATE INDEX ix_blackjack_member_host ON casino_blackjack_members(room_id, join_order);

CREATE TABLE casino_blackjack_rounds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID NOT NULL REFERENCES casino_blackjack_rooms(id),
    round_no BIGINT NOT NULL CHECK (round_no > 0),
    phase VARCHAR(16) NOT NULL DEFAULT 'BETTING' CHECK (phase IN ('BETTING', 'PLAYING', 'COMPLETE')),
    deck_cards TEXT NOT NULL DEFAULT '',
    dealer_cards TEXT NOT NULL DEFAULT '',
    turn_player_id UUID REFERENCES players(id),
    deadline_at TIMESTAMPTZ NOT NULL,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (room_id, round_no)
);
CREATE UNIQUE INDEX uq_blackjack_active_round ON casino_blackjack_rounds(room_id)
    WHERE phase IN ('BETTING', 'PLAYING');
CREATE INDEX ix_blackjack_round_due ON casino_blackjack_rounds(deadline_at)
    WHERE phase IN ('BETTING', 'PLAYING');
CREATE INDEX ix_blackjack_round_recent ON casino_blackjack_rounds(room_id, round_no DESC);

-- Members joining after the betting snapshot wait until the next round.
CREATE TABLE casino_blackjack_round_players (
    round_id UUID NOT NULL REFERENCES casino_blackjack_rounds(id),
    player_id UUID NOT NULL REFERENCES players(id),
    seat_no SMALLINT NOT NULL,
    wager BIGINT CHECK (wager > 0),
    cards TEXT NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL DEFAULT 'WAITING'
        CHECK (status IN ('WAITING', 'PLAYING', 'STAND', 'BUST', 'BLACKJACK')),
    payout BIGINT CHECK (payout >= 0),
    bet_operation_id UUID UNIQUE REFERENCES business_operations(id),
    settlement_operation_id UUID UNIQUE REFERENCES business_operations(id),
    settled_at TIMESTAMPTZ,
    PRIMARY KEY (round_id, player_id),
    CONSTRAINT ck_blackjack_settled CHECK ((payout IS NULL AND settled_at IS NULL)
        OR (payout IS NOT NULL AND wager IS NOT NULL AND settled_at IS NOT NULL))
);
CREATE INDEX ix_blackjack_player_round ON casino_blackjack_round_players(player_id, round_id);
