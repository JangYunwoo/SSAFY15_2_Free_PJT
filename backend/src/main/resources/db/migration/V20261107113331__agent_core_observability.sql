-- agent_core_observability
-- 에이전트 핵심 두뇌 · 기록 · 복구 (docs/agents/core-contract.md, docs/agents/metrics-contract.md).
-- 모두 추가만 한다 (기존 열 · 제약은 그대로). 롤백은 새 열 · 새 표를 쓰지 않는 이전 코드로 되돌리면 된다 (열은 NULL 허용 · 기본값).

-- 행동 공통 계약: 판단 · 상관 · 세계 상태 버전 · 실패 분류 · 증거(서버 원장 / 월드) · 복구 연결 · fencing token
ALTER TABLE agent_action_runs
    ADD COLUMN correlation_id      UUID,
    ADD COLUMN decision_id         BIGINT,
    ADD COLUMN world_state_version BIGINT,
    ADD COLUMN failure_class       VARCHAR(24),
    ADD COLUMN failure_version     VARCHAR(16),
    ADD COLUMN recovery            VARCHAR(12),
    ADD COLUMN server_proof        JSONB,
    ADD COLUMN world_proof         JSONB,
    ADD COLUMN evidence_level      VARCHAR(8)  NOT NULL DEFAULT 'none',
    ADD COLUMN recovered_from      UUID,
    ADD COLUMN fencing_token       BIGINT,
    ADD CONSTRAINT ck_agent_action_evidence CHECK (evidence_level IN ('none', 'server', 'world', 'both')),
    ADD CONSTRAINT ck_agent_action_recovery CHECK (recovery IS NULL OR recovery IN ('RETRY', 'REPLAN', 'FALLBACK', 'ABANDON')),
    ADD CONSTRAINT ck_agent_action_proofs CHECK ((server_proof IS NULL OR jsonb_typeof(server_proof) = 'object')
        AND (world_proof IS NULL OR jsonb_typeof(world_proof) = 'object'));
CREATE INDEX ix_agent_action_runs_failures ON agent_action_runs (player_id, failure_class, selected_at DESC)
    WHERE status = 'FAILED';
CREATE INDEX ix_agent_action_runs_decision ON agent_action_runs (decision_id) WHERE decision_id IS NOT NULL;

-- 판단 기록: 구조화된 근거만 (LLM 숨은 추론 · 프롬프트 · 대화 원문은 저장하지 않는다)
ALTER TABLE agent_decisions
    ADD COLUMN world_state_version BIGINT,
    ADD COLUMN goal_key            VARCHAR(80),
    ADD COLUMN policy_source       VARCHAR(8),
    ADD COLUMN reason_code         VARCHAR(40),
    ADD COLUMN reason_summary      VARCHAR(120),
    ADD COLUMN scored              JSONB,
    ADD COLUMN constraints_checked JSONB,
    ADD COLUMN expected_cost       INTEGER,
    ADD COLUMN expected_duration_s INTEGER,
    ADD COLUMN difficulty          VARCHAR(8),
    ADD COLUMN action_key          UUID,
    ADD CONSTRAINT ck_agent_decisions_policy CHECK (policy_source IS NULL OR policy_source IN ('rule', 'ai', 'admin')),
    ADD CONSTRAINT ck_agent_decisions_difficulty CHECK (difficulty IS NULL OR difficulty IN ('LOW', 'NORMAL', 'HIGH'));

-- 세계 상태 버전: 원장 요약이 바뀔 때마다 ledger_version, 원장 · 실행기 상태가 바뀔 때마다 world_version 이 1씩 는다
ALTER TABLE agent_runtime_state
    ADD COLUMN world_version  BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN ledger_version BIGINT NOT NULL DEFAULT 0;

-- 실행기 lease: 한 에이전트는 한 실행기만 움직인다. 인계될 때마다 token 이 커져 오래된 실행기의 기록을 막는다 (fencing)
CREATE TABLE agent_leases (
    player_id   UUID        PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    holder      VARCHAR(80) NOT NULL,
    token       BIGINT      NOT NULL,
    acquired_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    renewed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL,
    CONSTRAINT ck_agent_leases_token CHECK (token >= 1)
);
CREATE INDEX ix_agent_leases_expires ON agent_leases (expires_at);
