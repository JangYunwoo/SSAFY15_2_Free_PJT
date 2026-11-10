-- agent_population_target
-- 에이전트 수 목표 (2026-11-07): 이 수보다 적으면 서버가 10분마다 최대 10명씩 만든다 (AgentAutoPopulation). 0 이면 끔.
ALTER TABLE agent_workforce ADD COLUMN population_target INTEGER NOT NULL DEFAULT 50 CHECK (population_target BETWEEN 0 AND 200);
