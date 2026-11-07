-- agent_evaluation
-- AI 에이전트 평가기 (docs/designs/agent-evaluation.md).
-- 실행기가 행동 하나의 수명(고름 → 시작 → 진행 → 끝/실패/취소)과 1분마다 상태를 보낸다.
-- 서버는 이 기록과 기존 원장(지갑 · 물고기)을 비교해 에이전트별 지표를 계산한다.

-- 행동 수명: action_key 는 실행기가 만든 멱등 키다. 같은 키는 한 행만 생긴다.
CREATE TABLE agent_action_runs (
    id           BIGSERIAL PRIMARY KEY,
    player_id    UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    action_key   UUID         NOT NULL UNIQUE,
    activity     VARCHAR(40)  NOT NULL,
    source       VARCHAR(16)  NOT NULL,
    status       VARCHAR(16)  NOT NULL,
    attempts     INTEGER      NOT NULL DEFAULT 1,
    failure_code VARCHAR(40),
    dedupe_key   VARCHAR(80),
    detail       VARCHAR(300),
    coins        INTEGER,
    replays      INTEGER      NOT NULL DEFAULT 0,
    selected_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    started_at   TIMESTAMPTZ,
    finished_at  TIMESTAMPTZ,
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_agent_action_status CHECK (status IN ('SELECTED', 'STARTED', 'RUNNING', 'DONE', 'FAILED', 'CANCELLED')),
    CONSTRAINT ck_agent_action_source CHECK (source IN ('rule', 'ai', 'plan', 'admin', 'goal', 'quest', 'together', 'story', 'social', 'recovery')),
    CONSTRAINT ck_agent_action_attempts CHECK (attempts BETWEEN 1 AND 100)
);
CREATE INDEX ix_agent_action_runs_player_time ON agent_action_runs (player_id, selected_at DESC);
CREATE INDEX ix_agent_action_runs_dedupe ON agent_action_runs (player_id, dedupe_key, status) WHERE dedupe_key IS NOT NULL;

-- 1분마다 상태: 멈춤 · 정상 활동 시간 · 기억 사실 오류(실행기가 믿는 값 vs 원장)
CREATE TABLE agent_heartbeats (
    id            BIGSERIAL PRIMARY KEY,
    player_id     UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    activity      VARCHAR(40) NOT NULL,
    state         VARCHAR(20) NOT NULL,
    place         VARCHAR(80),
    x             REAL,
    z             REAL,
    progress      BIGINT      NOT NULL DEFAULT 0,
    waiting       VARCHAR(40),
    forced        BOOLEAN     NOT NULL DEFAULT FALSE,
    belief_coins  BIGINT,
    actual_coins  BIGINT,
    belief_fish   INTEGER,
    actual_fish   INTEGER
);
CREATE INDEX ix_agent_heartbeats_player_time ON agent_heartbeats (player_id, at DESC);

-- AI 호출 한 번마다: 목적 · 성공 · 지연 · 실패 이유 (원문은 남기지 않는다)
CREATE TABLE agent_ai_calls (
    id         BIGSERIAL PRIMARY KEY,
    player_id  UUID        REFERENCES players (id) ON DELETE CASCADE,
    purpose    VARCHAR(24) NOT NULL,
    ok         BOOLEAN     NOT NULL,
    latency_ms INTEGER,
    failure    VARCHAR(40),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_agent_ai_calls_player_time ON agent_ai_calls (player_id, created_at DESC);
CREATE INDEX ix_agent_ai_calls_time ON agent_ai_calls (created_at DESC);

-- 변경 전후 비교용 평가 스냅샷
CREATE TABLE agent_eval_snapshots (
    id           BIGSERIAL PRIMARY KEY,
    label        VARCHAR(80) NOT NULL,
    window_hours INTEGER     NOT NULL,
    report       JSONB       NOT NULL,
    created_by   UUID        REFERENCES players (id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_agent_eval_snapshots_time ON agent_eval_snapshots (created_at DESC);
