-- quest_abandon_status
-- 기존 기록·진행도는 보존하고 포기한 실행만 활성 상태에서 제외한다.
ALTER TABLE quest_runs DROP CONSTRAINT quest_runs_status_check;
ALTER TABLE quest_runs ADD CONSTRAINT quest_runs_status_check CHECK (
    status IN ('ACCEPTED','IN_PROGRESS','READY_TO_CLAIM','CLAIMED','FAILED','EXPIRED','ABANDONED')
);
