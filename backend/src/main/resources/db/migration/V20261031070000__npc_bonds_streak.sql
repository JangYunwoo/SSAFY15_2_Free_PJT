-- npc_bonds_streak
-- ============================================================================
--  6인방 숨겨진 호감도 10단계 (문종빈/1031/4번작업-2~7단계-설계.md 5단계)
--
--   - streak_days : 연속 방문 일 수 (서울 실제 날짜). 3일째부터 하루 한 번 +3
--   - streak_date : 연속 방문을 마지막으로 센 실제 날짜
--   - recall_date : 기억 맞추기 +3 을 마지막으로 받은 실제 날짜 (하루 한 번)
--   점수는 기존 score 그대로 (380 이 넘어도 됨). 기존 17명 줄은 0 · NULL 로 두고 쓰지 않는다
-- ============================================================================

ALTER TABLE npc_bonds ADD COLUMN streak_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE npc_bonds ADD COLUMN streak_date DATE;
ALTER TABLE npc_bonds ADD COLUMN recall_date DATE;
ALTER TABLE npc_bonds ADD CONSTRAINT ck_npc_bonds_streak CHECK (streak_days >= 0);
