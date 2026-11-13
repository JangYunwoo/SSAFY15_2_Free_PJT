-- agent_heartbeat_lease_provenance
ALTER TABLE agent_heartbeats ADD COLUMN fencing_token BIGINT;
COMMENT ON COLUMN agent_heartbeats.fencing_token IS 'Current runner lease token; NULL legacy observations cannot ground interactive activity replies';
