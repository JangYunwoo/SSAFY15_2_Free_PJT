-- (V56 에서 V58 로 옮김: V56__customization_snapshots 와 번호가 겹쳐 Flyway 가 기동하지 못함. main 머지 순서대로 V56 · V57 은 차량, 룰렛은 V58)
-- Multiplayer roulette. V39's 777-only casino_spins table is left untouched.
-- Runtime transitions, random outcomes, money movement, and warning decisions
-- are server responsibilities; this migration persists their durable state.

CREATE TABLE casino_roulette_rooms (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    machine_code VARCHAR(80) NOT NULL UNIQUE,
    phase        VARCHAR(16) NOT NULL DEFAULT 'START',
    round_no     BIGINT NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_casino_roulette_room_phase CHECK (phase IN ('START', 'BETTING', 'COMPLETE')),
    CONSTRAINT ck_casino_roulette_room_round_no CHECK (round_no >= 0)
);

-- The left-center machine currently placed in the Gangwon casino.
INSERT INTO casino_roulette_rooms (machine_code) VALUES ('gangwon-left-center');

CREATE TABLE casino_roulette_members (
    room_id     UUID NOT NULL REFERENCES casino_roulette_rooms(id),
    player_id   UUID NOT NULL REFERENCES players(id),
    seat_no     SMALLINT NOT NULL,
    join_order  BIGINT GENERATED ALWAYS AS IDENTITY,
    ready_at    TIMESTAMPTZ,
    joined_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (room_id, player_id),
    CONSTRAINT uq_casino_roulette_member_seat UNIQUE (room_id, seat_no),
    CONSTRAINT uq_casino_roulette_member_order UNIQUE (join_order),
    CONSTRAINT uq_casino_roulette_member_player UNIQUE (player_id),
    CONSTRAINT ck_casino_roulette_member_seat CHECK (seat_no BETWEEN 1 AND 4)
);
-- The host is the member with the smallest join_order. Removing a member in
-- START automatically makes the next earliest member the host.
CREATE INDEX ix_casino_roulette_members_host ON casino_roulette_members(room_id, join_order);

CREATE TABLE casino_roulette_rounds (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id             UUID NOT NULL REFERENCES casino_roulette_rooms(id),
    round_no            BIGINT NOT NULL,
    phase               VARCHAR(16) NOT NULL DEFAULT 'BETTING',
    betting_started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    betting_deadline_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '1 minute'),
    winning_segment     SMALLINT,
    multiplier          SMALLINT,
    spun_at             TIMESTAMPTZ,
    CONSTRAINT uq_casino_roulette_round_no UNIQUE (room_id, round_no),
    CONSTRAINT ck_casino_roulette_round_no CHECK (round_no > 0),
    CONSTRAINT ck_casino_roulette_deadline CHECK (betting_deadline_at = betting_started_at + interval '1 minute'),
    CONSTRAINT ck_casino_roulette_round_phase CHECK (
        (phase = 'BETTING' AND winning_segment IS NULL AND multiplier IS NULL AND spun_at IS NULL)
        OR (phase = 'COMPLETE' AND winning_segment IS NOT NULL
            AND winning_segment BETWEEN 0 AND 11 AND multiplier IS NOT NULL
            AND multiplier IN (0, 1, 3, 5, 10, 20) AND spun_at IS NOT NULL)
    )
);
CREATE UNIQUE INDEX uq_casino_roulette_active_round
    ON casino_roulette_rounds(room_id) WHERE phase = 'BETTING';
CREATE INDEX ix_casino_roulette_rounds_recent ON casino_roulette_rounds(room_id, round_no DESC);

-- Snapshot only the members present when START changes to BETTING. Anyone
-- joining during BETTING stays in members but has no row here until next round.
-- This row survives a closed UI/disconnect, so a missing bet can still be
-- warned when the wheel spins. The two operation IDs keep bet and settlement
-- independently idempotent across the one-minute gap.
CREATE TABLE casino_roulette_round_players (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    round_id                UUID NOT NULL REFERENCES casino_roulette_rounds(id),
    player_id               UUID NOT NULL REFERENCES players(id),
    wager                   BIGINT,
    bet_operation_id        UUID UNIQUE REFERENCES business_operations(id),
    bet_at                  TIMESTAMPTZ,
    bet_completed_at        TIMESTAMPTZ,
    payout                  BIGINT,
    settlement_operation_id UUID UNIQUE REFERENCES business_operations(id),
    settled_at              TIMESTAMPTZ,
    CONSTRAINT uq_casino_roulette_round_player UNIQUE (round_id, player_id),
    CONSTRAINT ck_casino_roulette_bet CHECK (
        (wager IS NULL AND bet_operation_id IS NULL AND bet_at IS NULL AND bet_completed_at IS NULL)
        OR (wager IS NOT NULL AND wager > 0 AND bet_operation_id IS NOT NULL AND bet_at IS NOT NULL)
    ),
    CONSTRAINT ck_casino_roulette_settlement CHECK (
        (payout IS NULL AND settlement_operation_id IS NULL AND settled_at IS NULL)
        OR (payout IS NOT NULL AND payout >= 0 AND wager IS NOT NULL
            AND settlement_operation_id IS NOT NULL AND settled_at IS NOT NULL)
    )
);
CREATE INDEX ix_casino_roulette_round_players_player
    ON casino_roulette_round_players(player_id, round_id);

-- One warning per unbet participant per spin. Warnings remain tied to the
-- player even after leaving/rejoining the room. The server counts warnings
-- within the first warning's one-hour window; a second warning records a
-- 30-minute block in blocked_until. Late joiners cannot receive a warning
-- for a round because they have no matching round_players row.
CREATE TABLE casino_roulette_warnings (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    round_id      UUID NOT NULL,
    player_id     UUID NOT NULL,
    warned_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    blocked_until TIMESTAMPTZ,
    CONSTRAINT uq_casino_roulette_warning_round_player UNIQUE (round_id, player_id),
    CONSTRAINT fk_casino_roulette_warning_participant FOREIGN KEY (round_id, player_id)
        REFERENCES casino_roulette_round_players(round_id, player_id),
    CONSTRAINT ck_casino_roulette_warning_block CHECK (
        blocked_until IS NULL OR blocked_until = warned_at + interval '30 minutes'
    )
);
CREATE INDEX ix_casino_roulette_warnings_player_time
    ON casino_roulette_warnings(player_id, warned_at DESC);
CREATE INDEX ix_casino_roulette_warnings_block
    ON casino_roulette_warnings(player_id, blocked_until DESC) WHERE blocked_until IS NOT NULL;
