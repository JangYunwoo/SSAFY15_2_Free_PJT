CREATE TABLE npc_voice_settings (
    npc_code VARCHAR(32) PRIMARY KEY CHECK (npc_code IN ('seohyun', 'yujin', 'dohyun', 'woojoo', 'seoa', 'jinuk')),
    gender VARCHAR(16) NOT NULL, age VARCHAR(24) NOT NULL, tone VARCHAR(16) NOT NULL,
    style VARCHAR(16) NOT NULL, speed DOUBLE PRECISION NOT NULL, seed BIGINT NOT NULL,
    revision BIGINT NOT NULL CHECK (revision > 0)
);
