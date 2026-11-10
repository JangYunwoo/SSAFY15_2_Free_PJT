-- agent_ai_calls_priority
-- 로드맵 10단계: AI 요청 우선순위 · 캐시 · 건너뜀과 대략의 비용(프롬프트 글자 수)을 에이전트별로 잰다.
ALTER TABLE agent_ai_calls ADD COLUMN IF NOT EXISTS priority VARCHAR(8);
ALTER TABLE agent_ai_calls ADD COLUMN IF NOT EXISTS cached BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE agent_ai_calls ADD COLUMN IF NOT EXISTS skipped BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE agent_ai_calls ADD COLUMN IF NOT EXISTS prompt_chars INTEGER;
