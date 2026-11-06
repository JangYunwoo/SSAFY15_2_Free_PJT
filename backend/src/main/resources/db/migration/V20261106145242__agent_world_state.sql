-- agent_world_state
-- 로드맵 2단계: 에이전트가 보는 세계 상태 통합 · 이벤트 공통 형식 (docs/designs/agent-world-state.md)

-- 이벤트 공통 형식. event_id 가 멱등 키다 (같은 이벤트는 한 번만 저장).
-- source 와 trust 는 짝이 정해져 있다: 서버가 원장에서 확인한 사실(server/fact) · 실행기가 본 것(runner/observation) ·
-- AI 가 만든 해석(ai/interpretation). 실행기는 server/fact 를 만들 수 없다.
CREATE TABLE agent_events (
    event_id       UUID         PRIMARY KEY,
    player_id      UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    type           VARCHAR(40)  NOT NULL,
    occurred_at    TIMESTAMPTZ  NOT NULL,
    received_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    source         VARCHAR(8)   NOT NULL,
    trust          VARCHAR(16)  NOT NULL,
    participants   JSONB        NOT NULL DEFAULT '[]'::jsonb,
    place          VARCHAR(80),
    payload        JSONB        NOT NULL DEFAULT '{}'::jsonb,
    result         VARCHAR(20),
    correlation_id UUID,
    CONSTRAINT ck_agent_events_source CHECK (
        (source = 'server' AND trust = 'fact')
        OR (source = 'runner' AND trust = 'observation')
        OR (source = 'ai' AND trust = 'interpretation')),
    CONSTRAINT ck_agent_events_participants CHECK (jsonb_typeof(participants) = 'array'),
    CONSTRAINT ck_agent_events_payload CHECK (jsonb_typeof(payload) = 'object')
);
CREATE INDEX ix_agent_events_player_time ON agent_events (player_id, occurred_at DESC);
CREATE INDEX ix_agent_events_correlation ON agent_events (correlation_id) WHERE correlation_id IS NOT NULL;

-- 실행기의 마지막 확정 상태 (재시작 뒤 복원). version 으로 늦게 온 저장이 새 상태를 덮지 않게 한다.
-- ledger 는 서버가 원장에서 마지막으로 본 요약 — 바뀌면 server/fact 이벤트를 만든다.
CREATE TABLE agent_runtime_state (
    player_id  UUID        PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    version    BIGINT      NOT NULL DEFAULT 0,
    state      JSONB       NOT NULL DEFAULT '{}'::jsonb,
    ledger     JSONB       NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_agent_runtime_state_object CHECK (jsonb_typeof(state) = 'object' AND jsonb_typeof(ledger) = 'object')
);
