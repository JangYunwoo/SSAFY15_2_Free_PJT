-- 운영 안정화: 자동 생성 총원과 동시 출근 목표를 150명으로 제한한다.
-- 이미 생성된 카드와 활동 기록은 보존하고, 실행기 상한으로 실제 접속 수만 줄인다.
ALTER TABLE agent_workforce
    ALTER COLUMN population_target SET DEFAULT 150;

UPDATE agent_workforce
SET population_target = LEAST(population_target, 150),
    target_online = LEAST(target_online, 150),
    updated_at = now()
WHERE id = 1;
