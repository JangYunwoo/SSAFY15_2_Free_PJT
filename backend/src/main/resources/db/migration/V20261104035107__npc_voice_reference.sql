-- npc_voice_reference
ALTER TABLE npc_voice_settings
    ADD COLUMN reference_wav BYTEA,
    ADD COLUMN reference_text VARCHAR(80),
    ADD CONSTRAINT npc_voice_reference_pair CHECK (
        (reference_wav IS NULL AND reference_text IS NULL) OR
        (reference_wav IS NOT NULL AND reference_text IS NOT NULL
            AND octet_length(reference_wav) BETWEEN 46 AND 480044
            AND length(trim(reference_text)) > 0)
    );
