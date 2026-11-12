-- racing_agent_drivers
-- 레이싱 "AI로 채우기" = 쉬고 있는 에이전트 계정 (실제 플레이어). 운전은 화면 AI 그대로, 에이전트는 이름 · 생김새 · 기록만.
--  * racing_agent_turns: 에이전트 한 명의 레이싱 차례. 화면이 받아 간 동안(leased_until) 다른 판에 안 나가고,
--    한 판 뒤 cooldown_until 까지 쉬어 다른 에이전트가 돌아가며 나간다. holder_id = 받아 간 회원 (판 만들 때 같은 회원만 쓸 수 있음).
--  * f1_race_entries.agent: 방장이 판에 넣은 에이전트 자리. 랩 대신 방장이 끝날 때 보낸 순위(agent_position)로 결과를 낸다.
--  * f1_race_results.agent: 에이전트 결과 줄. 사람 순위 · 포인트와 섞지 않는다 (사람 결과는 지금 그대로).
CREATE TABLE racing_agent_turns (
    player_id      uuid        PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    holder_id      uuid        REFERENCES players(id) ON DELETE SET NULL,
    leased_until   timestamptz,
    cooldown_until timestamptz,
    updated_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE f1_race_entries ADD COLUMN agent boolean NOT NULL DEFAULT false;
ALTER TABLE f1_race_entries ADD COLUMN agent_position smallint CHECK (agent_position IS NULL OR agent_position >= 1);
ALTER TABLE f1_race_entries ADD COLUMN agent_finished boolean;
ALTER TABLE f1_race_entries ADD COLUMN agent_time numeric(10, 3) CHECK (agent_time IS NULL OR agent_time > 0);

ALTER TABLE f1_race_results ADD COLUMN agent boolean NOT NULL DEFAULT false;
