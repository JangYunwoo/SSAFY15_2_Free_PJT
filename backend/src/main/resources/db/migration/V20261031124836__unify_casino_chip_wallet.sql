-- unify_casino_chip_wallet
-- Refuse to invalidate an outstanding inventory reservation during the transfer.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM inventory_stacks s JOIN item_definitions d ON d.id=s.item_definition_id
            WHERE d.code='CASINO_CHIP' AND s.reserved_quantity<>0) THEN
  RAISE EXCEPTION 'Resolve reserved CASINO_CHIP inventory before unifying casino wallets';
 END IF;
END $$;

CREATE TABLE casino_wallet_migrations (
 player_id uuid PRIMARY KEY REFERENCES players(id),
 inventory_chips bigint NOT NULL,
 lounge_chips bigint NOT NULL,
 balance_after bigint NOT NULL,
 migrated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO casino_wallet_migrations(player_id,inventory_chips,lounge_chips,balance_after)
SELECT s.player_id,s.quantity,coalesce(w.balance,0),s.quantity::bigint+coalesce(w.balance,0)
FROM inventory_stacks s JOIN item_definitions d ON d.id=s.item_definition_id
LEFT JOIN casino_lounge_wallets w ON w.player_id=s.player_id
WHERE d.code='CASINO_CHIP';

INSERT INTO casino_lounge_wallets(player_id,balance,last_grant_date)
SELECT player_id,balance_after,(now() AT TIME ZONE 'Asia/Seoul')::date FROM casino_wallet_migrations
ON CONFLICT(player_id) DO UPDATE SET balance=EXCLUDED.balance;
UPDATE inventory_stacks s SET quantity=0
FROM item_definitions d WHERE d.id=s.item_definition_id AND d.code='CASINO_CHIP';

ALTER TABLE casino_chip_spins ALTER COLUMN chip_balance_after TYPE bigint;
