-- vehicle_worker_capabilities
-- Authenticated, initialized worker capabilities. Expiring admission evidence,
-- never ownership, billing or a durable promise that a GPU cannot disconnect.
CREATE TABLE vehicle_worker_capabilities (
    worker_id varchar(100) PRIMARY KEY,
    protocol_version integer NOT NULL,
    worker_version varchar(80) NOT NULL,
    ready_modes jsonb NOT NULL DEFAULT '[]'::jsonb,
    last_seen_at timestamptz NOT NULL,
    CONSTRAINT ck_vehicle_worker_modes_array CHECK (jsonb_typeof(ready_modes)='array')
);
-- NULL keeps old admissions outside the new disconnected-worker queue deadline.
ALTER TABLE generation_jobs ADD COLUMN admission_protocol_version integer;
