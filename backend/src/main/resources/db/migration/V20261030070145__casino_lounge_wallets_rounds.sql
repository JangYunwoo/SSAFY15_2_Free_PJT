-- casino_lounge_wallets_rounds
CREATE TABLE casino_lounge_wallets (
 player_id uuid PRIMARY KEY REFERENCES players(id),
 balance bigint NOT NULL CHECK (balance >= 0),
 last_grant_date date NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE casino_lounge_rounds (
 id uuid PRIMARY KEY,
 player_id uuid NOT NULL REFERENCES players(id),
 game varchar(16) NOT NULL,
 state varchar(16) NOT NULL,
 data_json jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX casino_lounge_one_active ON casino_lounge_rounds(player_id) WHERE state='PLAYING';
CREATE INDEX casino_lounge_history ON casino_lounge_rounds(player_id,created_at DESC);
CREATE TABLE casino_lounge_ledger (
 id uuid PRIMARY KEY,
 player_id uuid NOT NULL REFERENCES players(id),
 round_id uuid REFERENCES casino_lounge_rounds(id),
 operation_id uuid NOT NULL REFERENCES business_operations(id),
 reason varchar(32) NOT NULL,
 amount bigint NOT NULL,
 balance_after bigint NOT NULL CHECK (balance_after >= 0),
 grant_date date,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(round_id,reason),
 UNIQUE(player_id,grant_date)
);
