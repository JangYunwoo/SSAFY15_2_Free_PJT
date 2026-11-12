-- agent_ai_prod_runs
-- AI 시민 운영 1회 ACTIVE 허가 (docs/agents/ai-citizen-production-one-action.md).
-- 운영에서 신일 한 명 · 낚시 한 세션만 AI 가 실행하도록, 허가한 실행 ID 마다 한 번만 판단을 받는다.
-- run_id 가 기본키라 동시에 두 요청이 와도 · 서버를 다시 켜도 같은 실행 ID 로 두 번 받지 않는다 (INSERT … ON CONFLICT DO NOTHING).
-- 한 번 받은 실행 ID 는 지우거나 되돌리지 않는다 (실행 전 거절이어도 다시 열지 않음).
CREATE TABLE agent_ai_prod_runs (
    run_id      VARCHAR(64) PRIMARY KEY,
    player_id   UUID        NOT NULL REFERENCES players(id),
    activity    VARCHAR(20) NOT NULL,
    decision_id BIGINT,
    claimed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_agent_ai_prod_runs_player ON agent_ai_prod_runs(player_id);
