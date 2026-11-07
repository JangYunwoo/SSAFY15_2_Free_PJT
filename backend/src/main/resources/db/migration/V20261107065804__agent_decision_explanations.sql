-- agent_decision_explanations
-- 관리자 화면 "왜 이 행동을 골랐나" (2026-11-07). 실제 선택에 쓴 구조화된 값만 담는다:
--   목표 종류 · 성격 · 후보별 점수와 곱한 값 · 빠진 후보와 이유 코드 · 규칙/LLM · LLM 상태 · 결과(성공 · 실패 · 건너뜀).
-- LLM 의 생각 문장 · 프롬프트 · 사용자 채팅(공개 · 비공개)은 넣지 않는다.
-- 보존: 서버가 7일이 지난 줄과 에이전트마다 최근 300개를 넘는 줄을 지운다 (에이전트 50명이 돌아도 크기가 묶임).
CREATE TABLE agent_decision_explanations (
    id           BIGSERIAL PRIMARY KEY,
    decision_id  BIGINT       REFERENCES agent_decisions (id) ON DELETE CASCADE,
    player_id    UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    kind         VARCHAR(12)  NOT NULL,
    picked       VARCHAR(40),
    rule         VARCHAR(20),
    engine       VARCHAR(8)   NOT NULL,
    llm_status   VARCHAR(24)  NOT NULL,
    goal         JSONB        NOT NULL DEFAULT '{}'::jsonb,
    personality  JSONB        NOT NULL DEFAULT '{}'::jsonb,
    scores       JSONB        NOT NULL DEFAULT '[]'::jsonb,
    excluded     JSONB        NOT NULL DEFAULT '[]'::jsonb,
    outcome      VARCHAR(10),
    failure_code VARCHAR(40),
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ,
    CONSTRAINT ck_agent_decision_explanations_kind CHECK (kind IN ('activity', 'chat')),
    CONSTRAINT ck_agent_decision_explanations_engine CHECK (engine IN ('rule', 'llm', 'none')),
    CONSTRAINT ck_agent_decision_explanations_outcome CHECK (outcome IS NULL OR outcome IN ('success', 'failure', 'skipped'))
);

CREATE INDEX ix_agent_decision_explanations_player ON agent_decision_explanations (player_id, id DESC);
CREATE INDEX ix_agent_decision_explanations_time ON agent_decision_explanations (created_at);
CREATE UNIQUE INDEX ux_agent_decision_explanations_decision ON agent_decision_explanations (decision_id) WHERE decision_id IS NOT NULL;
