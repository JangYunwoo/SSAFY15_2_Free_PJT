ALTER TABLE casino_blackjack_rounds
    ADD COLUMN currency text NOT NULL DEFAULT 'COIN'
    CHECK (currency IN ('COIN', 'LOUNGE_CHIP'));

-- No money has moved in these waiting rounds, so new bets use the shared chip wallet.
UPDATE casino_blackjack_rounds r SET currency='LOUNGE_CHIP'
WHERE r.phase='BETTING' AND NOT EXISTS (
    SELECT 1 FROM casino_blackjack_round_players p WHERE p.round_id=r.id AND p.wager IS NOT NULL
);

ALTER TABLE casino_blackjack_rounds ALTER COLUMN currency SET DEFAULT 'LOUNGE_CHIP';
