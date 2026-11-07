-- agent_learned_params
-- 로드맵 9단계: 제한된 경험 학습 (docs/designs/agent-learning.md)
-- 허용된 키 이름공간(성공률 · 시간 · 비용 · 수익 추정 · 전략 확률 · 관심 · 상대 선호)만, 값 범위와 한 번에 바뀌는 폭을 서버가 막는다.
-- 안전 한도 · 경제 규칙 · 인증/권한 · 코드 · 프롬프트는 학습 대상이 아니다 (키 자체를 받지 않음).
CREATE TABLE agent_learned_params (
    player_id   UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    param_key   VARCHAR(80)  NOT NULL,
    value       DOUBLE PRECISION NOT NULL,
    samples     INTEGER      NOT NULL DEFAULT 0,
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, param_key),
    CONSTRAINT ck_agent_learned_key CHECK (param_key ~ '^(success|duration_ms|income|cost|strategy|interest|partner)\.[a-z0-9_.:-]{1,60}$'),
    CONSTRAINT ck_agent_learned_samples CHECK (samples >= 0)
);
