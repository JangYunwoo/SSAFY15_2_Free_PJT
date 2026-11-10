-- agent_workforce
-- 에이전트 교대 출근 (2026-11-07): 동시에 섬에 있을 목표 인원 · 교대 길이 · 모두 출근/퇴근. 한 줄짜리 설정표.
CREATE TABLE agent_workforce (
    id            SMALLINT     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    mode          VARCHAR(12)  NOT NULL DEFAULT 'auto' CHECK (mode IN ('auto', 'all_in', 'all_out')),
    target_online INTEGER      NOT NULL DEFAULT 30 CHECK (target_online BETWEEN 0 AND 500),
    shift_hours   INTEGER      NOT NULL DEFAULT 3 CHECK (shift_hours BETWEEN 1 AND 24),
    updated_by    UUID         REFERENCES players (id) ON DELETE SET NULL,
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

INSERT INTO agent_workforce (id) VALUES (1);
