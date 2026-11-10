-- 관리자 장소 이동 지시는 place:<walkgrid spot id> 로 한 번만 전달한다.
ALTER TABLE agent_runtime_controls DROP CONSTRAINT IF EXISTS ck_agent_runtime_activity;
ALTER TABLE agent_runtime_controls
    ADD CONSTRAINT ck_agent_runtime_activity
    CHECK (forced_activity IS NULL
        OR forced_activity IN ('fishing','explore','home','chat','farming','minigame')
        OR forced_activity ~ '^place:[A-Za-z0-9_]{1,40}$');
