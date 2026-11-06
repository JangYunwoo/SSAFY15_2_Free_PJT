-- agent_goals
-- 로드맵 6단계: 목표 관리자와 반응형 재계획 (docs/designs/agent-goals.md)
-- 목표 나무: long(아파트 · 슈퍼카 · 메인스토리 · 레이싱 우승) → mid(계약금 · 면허 · 장비) → short(오늘 수입 · 판매 · 경기).
-- 완료 · 포기 조건은 서버가 원장으로 판정한다 (실행기의 자기 신고로 완료되지 않는다).
CREATE TABLE agent_goals (
    id                UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id         UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    goal_key          VARCHAR(80)  NOT NULL,
    parent_key        VARCHAR(80),
    level             VARCHAR(8)   NOT NULL,
    kind              VARCHAR(32)  NOT NULL,
    title             VARCHAR(80)  NOT NULL,
    params            JSONB        NOT NULL DEFAULT '{}'::jsonb,
    done_when         JSONB        NOT NULL DEFAULT '{}'::jsonb,
    abandon_when      JSONB        NOT NULL DEFAULT '{}'::jsonb,
    priority          SMALLINT     NOT NULL DEFAULT 50,
    status            VARCHAR(12)  NOT NULL DEFAULT 'ACTIVE',
    progress          REAL         NOT NULL DEFAULT 0,
    failures          INTEGER      NOT NULL DEFAULT 0,
    blocker           JSONB,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    finished_at       TIMESTAMPTZ,
    CONSTRAINT uq_agent_goal_key UNIQUE (player_id, goal_key),
    CONSTRAINT ck_agent_goal_level CHECK (level IN ('long', 'mid', 'short')),
    CONSTRAINT ck_agent_goal_status CHECK (status IN ('ACTIVE', 'BLOCKED', 'DONE', 'ABANDONED')),
    CONSTRAINT ck_agent_goal_priority CHECK (priority BETWEEN 0 AND 100),
    CONSTRAINT ck_agent_goal_progress CHECK (progress BETWEEN 0 AND 1),
    CONSTRAINT ck_agent_goal_json CHECK (jsonb_typeof(params) = 'object' AND jsonb_typeof(done_when) = 'object'
        AND jsonb_typeof(abandon_when) = 'object'),
    CONSTRAINT ck_agent_goal_finished CHECK ((status IN ('DONE', 'ABANDONED')) = (finished_at IS NOT NULL))
);
CREATE INDEX ix_agent_goals_player_status ON agent_goals (player_id, status, priority DESC);

-- 계획이 실패한 원인 (구조화)
CREATE TABLE agent_goal_failures (
    id         BIGSERIAL    PRIMARY KEY,
    goal_id    UUID         NOT NULL REFERENCES agent_goals (id) ON DELETE CASCADE,
    code       VARCHAR(40)  NOT NULL,
    detail     VARCHAR(200),
    action     VARCHAR(40),
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX ix_agent_goal_failures_goal ON agent_goal_failures (goal_id, created_at DESC);
