-- agent_story_execution
-- 로드맵 7단계: 메인스토리 실행 상태 (docs/designs/agent-story.md).
-- 서버 사실(돈 · 자산 · 스토리 완료)은 복제하지 않는다. 완료 판정은 원장 증거로만 하고, 여기엔 실행 제어만 저장한다.
CREATE TABLE agent_story_execution (
    player_id        UUID         PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    act              VARCHAR(20)  NOT NULL,
    objective_code   VARCHAR(60)  NOT NULL,
    task_kind        VARCHAR(40)  NOT NULL,
    status           VARCHAR(20)  NOT NULL DEFAULT 'IDLE',
    attempts         INTEGER      NOT NULL DEFAULT 0,
    blocker_code     VARCHAR(60),
    blocker_detail   JSONB,
    next_retry_at    TIMESTAMPTZ,
    paused           BOOLEAN      NOT NULL DEFAULT FALSE,
    last_action_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    last_evidence_at TIMESTAMPTZ,
    updated_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_agent_story_execution_status CHECK (status IN ('IDLE', 'PLANNED', 'RUNNING', 'WAITING', 'BLOCKED')),
    CONSTRAINT ck_agent_story_execution_attempts CHECK (attempts >= 0)
);

-- 대화 → 행동 → 결과 보고 → 후속 대화를 한 묶음(correlation_id)으로 남긴다. 같은 묶음의 같은 단계는 한 번만.
CREATE TABLE agent_story_events (
    id             BIGSERIAL    PRIMARY KEY,
    player_id      UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    act            VARCHAR(20)  NOT NULL,
    objective_code VARCHAR(60)  NOT NULL,
    event_type     VARCHAR(40)  NOT NULL,
    npc_code       VARCHAR(40),
    result         VARCHAR(20)  NOT NULL,
    detail         JSONB        NOT NULL DEFAULT '{}'::jsonb,
    correlation_id UUID         NOT NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_agent_story_event UNIQUE (player_id, correlation_id, event_type),
    CONSTRAINT ck_agent_story_event_detail CHECK (jsonb_typeof(detail) = 'object')
);
CREATE INDEX ix_agent_story_events_player_time ON agent_story_events (player_id, created_at DESC);
