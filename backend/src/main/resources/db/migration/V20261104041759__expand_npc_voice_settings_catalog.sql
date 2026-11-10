-- expand_npc_voice_settings_catalog
ALTER TABLE npc_voice_settings
    DROP CONSTRAINT npc_voice_settings_npc_code_check,
    ADD CONSTRAINT npc_voice_settings_npc_code_check CHECK (npc_code IN (
        'seohyun', 'yujin', 'dohyun', 'woojoo', 'seoa', 'jinuk',
        'actor', 'catchball', 'chicken', 'claw', 'fish', 'fruit',
        'garden', 'gunner', 'locks', 'parade'
    ));
