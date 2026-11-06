-- agent_population_patterns
-- 로드맵 15단계: 사람 집단 행동 패턴 (익명 집계만, 주 단위로 천천히 갱신) · docs/designs/agent-population.md
-- 개인 id · 닉네임 · 채팅 원문은 저장하지 않는다. 20명 미만이면 저장하지 않는다.
CREATE TABLE agent_population_patterns (
    week_start     DATE         PRIMARY KEY,
    patterns       JSONB        NOT NULL,
    eligible_users INTEGER      NOT NULL,
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_agent_population_group CHECK (eligible_users >= 20)
);
