-- vehicle_input_correction_query_indexes
-- Keep recovery/admission bounded by active requests, not all archived input
-- lineage, after public release. No changes to the earlier applied DDL.
CREATE INDEX vehicle_input_corrections_deadline
    ON vehicle_input_corrections(deadline) WHERE status IN ('QUEUED','RUNNING');
CREATE INDEX vehicle_input_corrections_player_recent
    ON vehicle_input_corrections(player_id, created_at DESC);
