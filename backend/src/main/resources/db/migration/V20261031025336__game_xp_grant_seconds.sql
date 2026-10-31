-- game_xp_grants.seconds (3번 작업 7단계: 관리자 "시간당 평균 경험치" · 최고 레벨 도달 시간 지표)
-- 서버가 잰 실제 플레이 시간(초). 모르는 판(옛 기록 · 낚시 등)은 NULL.
ALTER TABLE game_xp_grants ADD COLUMN seconds numeric(9, 2);
CREATE INDEX idx_game_xp_grants_created ON game_xp_grants(created_at);
