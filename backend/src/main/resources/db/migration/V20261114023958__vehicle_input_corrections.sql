-- vehicle_input_corrections
-- Separate zero-cost preprocessing. Existing generation/billing/lease tables
-- are untouched; source/output are normal retained GENERATION_SOURCE files.
CREATE TABLE vehicle_input_corrections (
    id uuid PRIMARY KEY,
    player_id uuid NOT NULL REFERENCES players(id),
    source_file_id uuid NOT NULL REFERENCES uploaded_files(id),
    output_file_id uuid REFERENCES uploaded_files(id),
    status varchar(16) NOT NULL CHECK (status IN ('QUEUED','RUNNING','SUCCEEDED','FAILED','CANCELLED','TIMEOUT')),
    worker_id varchar(100),
    lease_token uuid,
    request_key uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    deadline timestamptz NOT NULL,
    error_code varchar(60),
    version varchar(60) NOT NULL DEFAULT 'game-input-sdxl-canny-v1',
    UNIQUE (player_id, request_key)
);
CREATE INDEX vehicle_input_corrections_queue ON vehicle_input_corrections(created_at)
    WHERE status = 'QUEUED';
CREATE TABLE vehicle_input_workers (
    worker_id varchar(100) PRIMARY KEY,
    version varchar(60) NOT NULL,
    seen_at timestamptz NOT NULL DEFAULT now()
);
