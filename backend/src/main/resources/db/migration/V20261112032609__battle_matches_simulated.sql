-- battle_matches_simulated
-- 사람이 안 와서 상주 에이전트끼리 돌린 가상 경기 (게임은 돌리지 않고 숙련도로 결과만). 보상 절반 · 시즌 순위 제외
ALTER TABLE battle_matches ADD COLUMN simulated boolean NOT NULL DEFAULT false;
