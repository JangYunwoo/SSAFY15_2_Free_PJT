-- Keep historical one-chip spins readable while accepting the ten-chip paytable.
ALTER TABLE casino_chip_spins DROP CONSTRAINT casino_chip_spins_wager_check;
ALTER TABLE casino_chip_spins ADD CONSTRAINT casino_chip_spins_wager_check CHECK (wager IN (1, 10));
ALTER TABLE casino_chip_spins DROP CONSTRAINT ck_casino_chip_spins_payout;
ALTER TABLE casino_chip_spins ADD CONSTRAINT ck_casino_chip_spins_payout CHECK (payout IN (0, 1, 5, 38, 100, 200, 10, 50, 380, 1000));
