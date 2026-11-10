-- agent_memories
-- 로드맵 5단계: 기억 종류 분리와 정확한 회상 (docs/designs/agent-memory.md)
-- 사실(fact)은 저장된 글이 아니라 회상 때 원장에서 다시 확인한다. AI 요약(summary/ai)은 사실로 확정하지 않는다.
CREATE TABLE agent_memories (
    id               BIGSERIAL    PRIMARY KEY,
    player_id        UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    kind             VARCHAR(12)  NOT NULL,
    origin           VARCHAR(8)   NOT NULL,
    subject          VARCHAR(80)  NOT NULL,
    counterpart_id   UUID         REFERENCES players (id) ON DELETE CASCADE,
    content          VARCHAR(300) NOT NULL,
    facts            JSONB        NOT NULL DEFAULT '{}'::jsonb,
    importance       SMALLINT     NOT NULL DEFAULT 3,
    source_event_id  UUID,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    last_recalled_at TIMESTAMPTZ,
    recall_count     INTEGER      NOT NULL DEFAULT 0,
    expires_at       TIMESTAMPTZ,
    CONSTRAINT ck_agent_memory_kind CHECK (kind IN ('fact', 'episode', 'relation', 'conversation', 'summary', 'procedure')),
    CONSTRAINT ck_agent_memory_origin CHECK (origin IN ('direct', 'claim', 'rumor', 'ai')),
    -- AI 요약은 origin=ai 로만, AI 가 직접 경험을 주장하지 못한다
    CONSTRAINT ck_agent_memory_summary_ai CHECK ((kind = 'summary') = (origin = 'ai')),
    CONSTRAINT ck_agent_memory_importance CHECK (importance BETWEEN 1 AND 10),
    CONSTRAINT ck_agent_memory_facts CHECK (jsonb_typeof(facts) = 'object')
);
CREATE INDEX ix_agent_memories_player_time ON agent_memories (player_id, created_at DESC);
CREATE INDEX ix_agent_memories_counterpart ON agent_memories (player_id, counterpart_id) WHERE counterpart_id IS NOT NULL;
CREATE INDEX ix_agent_memories_expiry ON agent_memories (expires_at) WHERE expires_at IS NOT NULL;
CREATE UNIQUE INDEX ux_agent_memories_event ON agent_memories (player_id, source_event_id) WHERE source_event_id IS NOT NULL;
