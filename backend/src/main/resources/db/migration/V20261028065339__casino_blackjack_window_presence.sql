-- A mounted game panel renews this lease; a matching close marks it closed immediately.
ALTER TABLE casino_blackjack_members
    ADD COLUMN window_id UUID,
    ADD COLUMN window_open BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN window_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- A timed-out, closed blackjack window forfeits its already placed wager.
ALTER TABLE casino_blackjack_round_players
    DROP CONSTRAINT casino_blackjack_round_players_status_check;
ALTER TABLE casino_blackjack_round_players
    ADD CONSTRAINT casino_blackjack_round_players_status_check
    CHECK (status IN ('WAITING', 'PLAYING', 'STAND', 'BUST', 'BLACKJACK', 'FORFEIT'));
