-- fishing_rod_thirty_catches
-- 기존 소모 비율을 유지하며 100점/50회에서 60점/30회로 조정한다.
UPDATE player_fishing_rods SET durability=FLOOR(durability * 0.3)::integer * 2;
ALTER TABLE player_fishing_rods ALTER COLUMN durability SET DEFAULT 60;
-- 기존 0~100 제약은 유지해 배포 전환 중 이전 앱의 수리 쓰기도 허용한다.
