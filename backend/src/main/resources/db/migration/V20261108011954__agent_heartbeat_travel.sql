-- agent_heartbeat_travel
-- 이동 관측 (작업지시 1번): 에이전트가 무엇으로 · 어디로 가는지, 막혔는지를 하트비트에 같이 남긴다.
-- 모두 NULL 허용 · 기본값 있음 → 옛 행과 옛 실행기 보고는 그대로 유효하다.
ALTER TABLE agent_heartbeats
    ADD COLUMN travel_mode   VARCHAR(10),
    ADD COLUMN travel_phase  VARCHAR(20),
    ADD COLUMN dest_place    VARCHAR(80),
    ADD COLUMN dest_x        REAL,
    ADD COLUMN dest_z        REAL,
    ADD COLUMN stuck_reason  VARCHAR(20),
    ADD COLUMN stuck_seconds INTEGER NOT NULL DEFAULT 0;

ALTER TABLE agent_heartbeats
    ADD CONSTRAINT ck_agent_heartbeats_travel_mode CHECK (travel_mode IS NULL OR travel_mode IN ('walk', 'run', 'car', 'subway')),
    ADD CONSTRAINT ck_agent_heartbeats_stuck_seconds CHECK (stuck_seconds BETWEEN 0 AND 86400);
