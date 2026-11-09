-- account_withdrawal_and_design_custody
-- The service creates a credential-free custodian on first use, under an advisory lock.
CREATE TABLE server_design_custodian (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    account_id UUID NOT NULL UNIQUE REFERENCES accounts(id),
    player_id UUID NOT NULL UNIQUE REFERENCES players(id)
);


CREATE TABLE account_withdrawals (
    account_id UUID PRIMARY KEY REFERENCES accounts(id),
    player_id UUID NOT NULL UNIQUE REFERENCES players(id),
    withdrawn_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Original creators and immutable customization snapshots remain as historical evidence.
CREATE TABLE retired_design_custody (
    resource_kind VARCHAR(20) NOT NULL CHECK(resource_kind IN ('DESIGN','CUSTOMIZATION')),
    resource_id UUID NOT NULL,
    original_player_id UUID NOT NULL REFERENCES players(id),
    custodian_player_id UUID NOT NULL REFERENCES players(id),
    design_sha256 CHAR(64) CHECK (design_sha256 IS NULL OR design_sha256 ~ '^[0-9a-f]{64}$'),
    transferred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY(resource_kind,resource_id)
);
CREATE INDEX ix_retired_design_fingerprint ON retired_design_custody(design_sha256)
    WHERE resource_kind='CUSTOMIZATION';
CREATE INDEX ix_design_version_checksum ON design_versions(checksum);
ALTER TABLE loans DROP CONSTRAINT ck_loan_status;
ALTER TABLE loans ADD CONSTRAINT ck_loan_status CHECK (
    (status='ACTIVE' AND closed_at IS NULL)
    OR (status='PAID' AND closed_at IS NOT NULL AND principal_left=0 AND interest_left=0)
    OR (status IN ('FORECLOSED','FORGIVEN') AND closed_at IS NOT NULL)
);
-- FORGIVEN retains the unpaid amounts for audit; it is never collectible or accruing.
