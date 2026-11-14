-- vehicle_input_subject_confirmation
-- User declaration, never an automated identity classification. NULL retains
-- unknown provenance for older requests and single-view inputs.
ALTER TABLE generation_jobs ADD COLUMN same_subject_confirmed boolean;
