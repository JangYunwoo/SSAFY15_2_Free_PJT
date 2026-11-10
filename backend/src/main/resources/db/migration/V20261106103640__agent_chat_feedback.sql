-- agent_chat_feedback
CREATE TABLE agent_chat_feedback (
    id              BIGSERIAL PRIMARY KEY,
    agent_player_id UUID        NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    text            VARCHAR(80) NOT NULL,
    positive        BOOLEAN     NOT NULL,
    created_by      UUID        NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (agent_player_id, text, created_by)
);

CREATE INDEX idx_agent_chat_feedback_recent
    ON agent_chat_feedback(agent_player_id, created_at DESC);
