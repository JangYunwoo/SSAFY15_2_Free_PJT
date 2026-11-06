-- 관리자 행동 지시에 farming · minigame 추가 (agents/farm.mjs · minigame.mjs)
ALTER TABLE agent_runtime_controls DROP CONSTRAINT IF EXISTS ck_agent_runtime_activity;
ALTER TABLE agent_runtime_controls
    ADD CONSTRAINT ck_agent_runtime_activity
    CHECK (forced_activity IS NULL OR forced_activity IN ('fishing','explore','home','chat','farming','minigame'));
