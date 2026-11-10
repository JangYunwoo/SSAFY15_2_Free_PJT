-- AI 에이전트 유저의 기억 · 판단 기록 (설계 docs/designs/ai-agent-users.md 4단계)
-- 에이전트는 보통 유저 계정으로 접속한다. 어떤 계정이 에이전트인지는 설정(app.agents.login-ids)으로 정한다.

-- 일기: 한 일 · 결과 (번 돈은 숫자 칸으로 따로 → 활동별 평균을 바로 계산)
CREATE TABLE agent_journal (
    id          BIGSERIAL PRIMARY KEY,
    player_id   UUID         NOT NULL REFERENCES players (id),
    kind        VARCHAR(16)  NOT NULL,
    activity    VARCHAR(40)  NOT NULL,
    coins       INTEGER,
    count       INTEGER,
    summary     VARCHAR(300) NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_agent_journal_kind CHECK (kind IN ('did', 'heard', 'chat', 'plan'))
);
CREATE INDEX ix_agent_journal_player_time ON agent_journal (player_id, created_at DESC);

-- 판단 기록: 후보 · 고른 것 · 이유 · 근거 · 누가 골랐나(AI / 규칙) · 결과
CREATE TABLE agent_decisions (
    id          BIGSERIAL PRIMARY KEY,
    player_id   UUID         NOT NULL REFERENCES players (id),
    candidates  JSONB        NOT NULL,
    picked      VARCHAR(40)  NOT NULL,
    reason      VARCHAR(300) NOT NULL,
    evidence    JSONB        NOT NULL DEFAULT '{}'::jsonb,
    decided_by  VARCHAR(8)   NOT NULL,
    latency_ms  INTEGER,
    result      VARCHAR(300),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ,
    CONSTRAINT ck_agent_decisions_by CHECK (decided_by IN ('ai', 'rule'))
);
CREATE INDEX ix_agent_decisions_player_time ON agent_decisions (player_id, created_at DESC);
CREATE INDEX ix_agent_decisions_time ON agent_decisions (created_at DESC);
