-- agent_population_runs
-- 에이전트 수 채우기(10분마다 · 관리자 [지금 채우기]) 한 번의 결과. 관리자 화면의 최근 성공 · 실패 수와 마지막 실패 이유.
-- 비밀번호 · 개인정보는 담지 않는다 (실패 이유는 정해진 오류 코드와 서버가 만든 짧은 설명만). 14일이 지나면 서버가 지운다.
CREATE TABLE agent_population_runs (
    id                  BIGSERIAL PRIMARY KEY,
    at                  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    trigger             VARCHAR(20)  NOT NULL,
    target              INTEGER      NOT NULL,
    before_count        INTEGER      NOT NULL,
    needed              INTEGER      NOT NULL,
    created             INTEGER      NOT NULL,
    failed              INTEGER      NOT NULL,
    retried             INTEGER      NOT NULL,
    last_failure_code   VARCHAR(40),
    last_failure_reason VARCHAR(200)
);

CREATE INDEX ix_agent_population_runs_at ON agent_population_runs (at DESC);
