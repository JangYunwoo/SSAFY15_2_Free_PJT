-- 실행기 설정 (관리자 → DB → 실행기 15초마다): { commute: { mode: random|fixed|off, minute, backMinutes }, enabled }
ALTER TABLE agent_runtime_controls ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb;
