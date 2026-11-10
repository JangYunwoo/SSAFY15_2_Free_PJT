-- agent_relations
-- 로드맵 8단계: 다중 에이전트 사회 (docs/designs/agent-society.md)
-- 상호작용(같이 놀기 · 대화 · 경쟁 · 선물)을 세고, 서버가 관계(친구 · 단골 · 라이벌 · 팀)를 정한다.
CREATE TABLE agent_interactions (
    id          BIGSERIAL   PRIMARY KEY,
    agent_id    UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    other_id    UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    kind        VARCHAR(16) NOT NULL,
    outcome     VARCHAR(8),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_agent_interaction_kind CHECK (kind IN ('together', 'chat', 'compete', 'gift', 'promise')),
    CONSTRAINT ck_agent_interaction_outcome CHECK (outcome IS NULL OR outcome IN ('win', 'lose', 'draw')),
    CONSTRAINT ck_agent_interaction_self CHECK (agent_id <> other_id)
);
CREATE INDEX ix_agent_interactions_pair ON agent_interactions (agent_id, other_id, created_at DESC);
CREATE INDEX ix_agent_interactions_agent_time ON agent_interactions (agent_id, created_at DESC);
