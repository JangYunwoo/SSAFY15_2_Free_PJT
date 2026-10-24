-- racing_rewards_seen: 보상함 "새 보상" 배지를 서버가 정한다 (브라우저 저장 대신).
-- 보상함을 연 시각이 들어가고, NULL = 아직 안 본 새 보상.
ALTER TABLE racing_rewards ADD COLUMN seen_at timestamptz;
