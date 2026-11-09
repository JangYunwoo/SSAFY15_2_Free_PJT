-- agent_game_skill
-- 작업지시 3번 "에이전트 게임 실력 성장": 게임별(배틀 · 레이싱) 숙련도를 따로 저장한다 (한 게임 실력이 다른 게임에 옮겨 가지 않음).
--  level 0~cap: 실제 행동 능력(반응 · 조준 오차 · 사격 리듬 …)으로 바뀐다. cap 은 난이도 구간(초급 · 중급 · 고급)의 상한.
--  history: 판마다 실제 지표(순위 · 생존 · 피해 · 교전 여부)와 바뀌기 전후 · 무시한 이유(잠수 · 고의 패배 의심 · 하루 상한)를 남긴다.
CREATE TABLE agent_game_skill (
    player_id  UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    game       VARCHAR(20)  NOT NULL,
    tier       VARCHAR(12)  NOT NULL,
    level      REAL         NOT NULL,
    cap        REAL         NOT NULL,
    samples    INTEGER      NOT NULL DEFAULT 0,
    day_gain   REAL         NOT NULL DEFAULT 0,
    gain_day   DATE,
    updated_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, game),
    CONSTRAINT ck_agent_game_skill_game CHECK (game IN ('battle', 'racing')),
    CONSTRAINT ck_agent_game_skill_tier CHECK (tier IN ('beginner', 'intermediate', 'advanced')),
    CONSTRAINT ck_agent_game_skill_level CHECK (level >= 0 AND level <= cap AND cap <= 1)
);

CREATE TABLE agent_game_skill_history (
    id        BIGSERIAL    PRIMARY KEY,
    player_id UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    game      VARCHAR(20)  NOT NULL,
    at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    before    REAL         NOT NULL,
    after     REAL         NOT NULL,
    metrics   JSONB        NOT NULL DEFAULT '{}'::jsonb,
    ignored   VARCHAR(30)
);
CREATE INDEX ix_agent_game_skill_history_player ON agent_game_skill_history (player_id, game, at DESC);
