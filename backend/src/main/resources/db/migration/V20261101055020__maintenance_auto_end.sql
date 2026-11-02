-- maintenance_auto_end (9번 2-d, 기본안 D7)
-- 예상 종료(ends_at)가 지나면 5초 작업이 점검을 닫는다 (ended_by NULL, end_reason 'EXPIRED').
-- 만들 때 auto_end=false 를 고르면 예전처럼 관리자가 "점검 끝" 을 눌러야 끝난다.
ALTER TABLE maintenance_windows
    ADD COLUMN auto_end   BOOLEAN     NOT NULL DEFAULT true,
    ADD COLUMN end_reason VARCHAR(20);

-- 이 마이그레이션 전에 만든 열린 점검은 "손으로만 끝남" 약속으로 만들어졌으니 그대로 둔다
UPDATE maintenance_windows SET auto_end = false WHERE ended_at IS NULL;
-- 이미 끝난 점검은 모두 관리자가 끝낸 것
UPDATE maintenance_windows SET end_reason = 'MANUAL' WHERE ended_at IS NOT NULL;

ALTER TABLE maintenance_windows
    ADD CONSTRAINT ck_maintenance_end_reason CHECK (end_reason IS NULL OR end_reason IN ('MANUAL', 'EXPIRED'));
