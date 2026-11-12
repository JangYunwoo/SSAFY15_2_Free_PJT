-- agent_ai_prod_run_stages
-- AI 시민 운영 단계별 허가 (docs/agents/ai-citizen-experience-home-production.md).
-- 기존 운영 1회(낚시) 표에 단계(fishing · sell · buy) · 시도 수 · 서버가 정한 허용 범위를 더한다. 추가만 한다 (기존 행 · 열 그대로).
--   stage    : 그 실행 ID 가 허락한 단계. 예전 행은 fishing
--   attempts : 같은 실행 ID 로 받은 판단 수. 구매(buy)만 "실행 전 거절(가격 변경 등)" 뒤 한 번 더 (최대 2), 나머지는 1
--   allowed  : 확보 순간 서버가 정한 범위 (sell = 이번 낚시에서 잡은 물고기 id 목록, buy = 승인 주택 · 가격 · 최대 지출)
ALTER TABLE agent_ai_prod_runs
    ADD COLUMN stage    VARCHAR(16) NOT NULL DEFAULT 'fishing',
    ADD COLUMN attempts INTEGER     NOT NULL DEFAULT 1,
    ADD COLUMN allowed  JSONB,
    ADD CONSTRAINT ck_agent_ai_prod_runs_stage CHECK (stage IN ('fishing', 'sell', 'buy')),
    ADD CONSTRAINT ck_agent_ai_prod_runs_attempts CHECK (attempts BETWEEN 1 AND 2),
    ADD CONSTRAINT ck_agent_ai_prod_runs_allowed CHECK (allowed IS NULL OR jsonb_typeof(allowed) = 'object');
