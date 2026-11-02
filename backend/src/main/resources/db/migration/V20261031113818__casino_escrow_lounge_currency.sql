-- casino_escrow_lounge_currency
ALTER TABLE casino_escrows ADD COLUMN currency varchar(20) NOT NULL DEFAULT 'COIN';
ALTER TABLE casino_escrows ADD CONSTRAINT ck_casino_escrow_currency CHECK (currency IN ('COIN', 'LOUNGE_CHIP'));
