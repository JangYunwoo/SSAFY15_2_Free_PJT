-- racing_agent_results
-- 레이싱 센터 에이전트 결과: 혼자 하기 AI 자리(SOLO · RANKED) · 멀티 방 빈자리(ROOM) · 사람 없을 때 에이전트끼리 가상 경주(VIRTUAL).
-- 사람 기록표(racing_results)와 따로 두어 맵 랭킹 · 오늘의 서킷 · 랭크 RP 에 섞이지 않는다. 경험치는 사람과 같은 순위 점수(가상 경주는 절반).
CREATE TABLE racing_agent_results (
    id          uuid          PRIMARY KEY,
    player_id   uuid          NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    race_id     uuid          NOT NULL,
    source      varchar(16)   NOT NULL CHECK (source IN ('SOLO', 'RANKED', 'ROOM', 'VIRTUAL')),
    tier        varchar(20)   NOT NULL,
    map_id      varchar(80)   NOT NULL,
    laps        smallint      NOT NULL CHECK (laps >= 1),
    -- 완주 순위 (미완주 NULL) · 같이 달린 차 수
    place       smallint      CHECK (place IS NULL OR place >= 1),
    field       smallint      NOT NULL CHECK (field >= 1),
    finished    boolean       NOT NULL,
    finish_time numeric(10, 3) CHECK (finish_time IS NULL OR finish_time > 0),
    -- 사람 없이 서버가 결과만 낸 판 (화면 경기 없음)
    simulated   boolean       NOT NULL DEFAULT false,
    xp_points   integer       NOT NULL DEFAULT 0,
    created_at  timestamptz   NOT NULL,
    CONSTRAINT uq_racing_agent_results UNIQUE (race_id, player_id)
);
CREATE INDEX idx_racing_agent_results_player ON racing_agent_results(player_id, created_at DESC);
CREATE INDEX idx_racing_agent_results_virtual ON racing_agent_results(created_at DESC) WHERE simulated;
